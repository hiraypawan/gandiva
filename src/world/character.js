// Astra Yug — Vampire Noble character factory.
//
// Loads the exported GLB variants (public/models/vampire_noble_*.glb, built by
// Character/build/export_game.py) once and hands out cheap animated instances.
// Each instance is a SkeletonUtils clone with its own AnimationMixer and its own
// material copies (so battle soot / burn marks stay per fighter), while geometry,
// textures, skeleton data and the 9 baked clips (IDLE, WALK, RUN, CROUCH, JUMP,
// FLY, COMBAT_ATTACK, HURT, DEATH) are shared.
//
// The model faces +Z at rotation.y = 0 (same convention as the game's yaw).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

export const CHARACTER_URLS = {
  hero: '/models/vampire_noble_hero.glb',   // LOD0, ~136k tris incl. hair cards — player + 1v1 opponent
  low:  '/models/vampire_noble_low.glb',    // LOD2, ~25k tris incl. hair cards — allies / crowd
};

export const CLIP_NAMES = ['IDLE', 'WALK', 'RUN', 'CROUCH', 'JUMP', 'FLY', 'COMBAT_ATTACK', 'HURT', 'DEATH'];

const _assets = {};
const _loading = {};

/** Start downloading the GLB variants (idempotent). Safe to call at boot. */
export function preloadCharacters(variants = Object.keys(CHARACTER_URLS)) {
  const loader = new GLTFLoader();
  return Promise.all(variants.map((v) => {
    if (_assets[v]) return Promise.resolve(_assets[v]);
    if (_loading[v]) return _loading[v];
    const url = CHARACTER_URLS[v];
    if (!url) return Promise.resolve(null);
    _loading[v] = loader.loadAsync(url).then((gltf) => {
      const template = gltf.scene;
      template.updateMatrixWorld(true);
      const animations = {};
      for (const clip of gltf.animations) {
        clip.optimize?.();
        animations[clip.name] = clip;
      }
      _assets[v] = { template, animations };
      return _assets[v];
    }).catch((err) => {
      console.warn('[character] failed to load', url, err);
      return null;
    });
    return _loading[v];
  }));
}

export function characterReady(variant = 'hero') {
  return !!_assets[variant];
}

// shared rest-pose world positions of every bone in a template (used to place props)
function restPoseWorld(template) {
  const out = {};
  template.traverse((o) => {
    if (o.isBone) out[o.name] = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  });
  return out;
}

const _tmpM = new THREE.Matrix4();
const _tmpQ = new THREE.Quaternion();
const _tmpE = new THREE.Euler();
const _tmpS = new THREE.Vector3();

export class CharacterInstance {
  constructor(variant = 'low', { castShadow = variant === 'hero' } = {}) {
    this.variant = variant;
    // only the hero LOD (player + 1v1 opponent) casts real shadows; the crowd LOD relies
    // on its soft blob shadow — the skinned shadow pass was ~25% of the crowd frame cost
    this._castShadow = castShadow;
    this.root = new THREE.Group();
    this.root.name = 'character';
    this.ready = false;
    this.mixer = null;
    this.actions = {};
    this.clipDur = {};
    this.current = null;
    this.currentAction = null;
    this.bones = {};
    this.materials = [];
    this.meshes = [];
    this.skinned = null;
    this._wanted = null;    // { name, opts } requested before the GLB finished loading
    this._attachments = [];
    this._onReady = [];
    const a = _assets[variant];
    if (a) this._attach(a);
    else preloadCharacters([variant]).then((res) => {
      const aa = _assets[variant];
      if (aa && !this.ready) this._attach(aa);
    });
  }

  onReady(fn) { if (this.ready) fn(this); else this._onReady.push(fn); }

  _attach(asset) {
    const model = cloneSkeleton(asset.template);
    this.model = model;
    this.root.add(model);
    this.root.updateMatrixWorld(true);
    // per-instance copies of bones (the clone has its own bone objects)
    model.traverse((o) => {
      if (o.isBone) {
        // GLTFLoader strips dots from node names (DEF-hand.R -> DEF-handR); the original
        // name is kept in userData.name, so register both spellings
        const orig = o.userData && o.userData.name ? o.userData.name : o.name;
        this.bones[orig] = o;
        this.bones[o.name] = o;
      }
      if (o.isMesh) {
        o.castShadow = this._castShadow;
        o.receiveShadow = true;
        // the coat / hair straddle the bind-pose bounds, so skip frustum culling
        // (there is only a handful of these per arena anyway)
        o.frustumCulled = false;
        if (Array.isArray(o.material)) o.material = o.material.map((m) => m.clone());
        else if (o.material) o.material = o.material.clone();
        if (Array.isArray(o.material)) {
          for (const m of o.material) if (m && m.isMeshStandardMaterial && !this.materials.includes(m)) this.materials.push(m);
        } else if (o.material && o.material.isMeshStandardMaterial && !this.materials.includes(o.material)) {
          this.materials.push(o.material);
        }
        this.meshes.push(o);
        if (o.isSkinnedMesh && !this.skinned) this.skinned = o;
      }
    });
    // in-game material tune: the crimson iris carries further at distance when its
    // emissive is stronger (the camera-relative character lights in env.js do the rest)
    for (const m of this.materials) {
      if (m.name === 'W_Eye') m.emissiveIntensity = 1.35;
    }
    // animation mixer + actions
    this.mixer = new THREE.AnimationMixer(model);
    for (const name of CLIP_NAMES) {
      const clip = asset.animations[name];
      if (!clip) continue;
      const act = this.mixer.clipAction(clip);
      act.enabled = true;
      this.actions[name] = act;
      this.clipDur[name] = clip.duration;
    }
    this.ready = true;
    for (const fn of this._onReady) { try { fn(this); } catch (e) { console.warn(e); } }
    this._onReady.length = 0;
    // replay anything requested while loading
    if (this._wanted) {
      const w = this._wanted; this._wanted = null;
      this.play(w.name, w.opts, true);
    }
    // (re)attach props queued before load
    for (const at of this._attachments) this._placeAttachment(at);
  }

  /**
   * Play a clip. Same-name requests keep playing (unless restart) so calling this
   * every frame from a state machine is cheap.
   * opts: { fade, loop, clamp, timeScale, restart }
   */
  play(name, opts = {}, force = false) {
    const o = opts || {};
    if (!this.ready) { this._wanted = { name, opts: o }; return null; }
    const act = this.actions[name];
    if (!act) return null;
    const fade = o.fade ?? 0.18;
    const timeScale = o.timeScale ?? 1;
    if (!force && this.current === name && !o.restart) {
      if (act.timeScale !== timeScale) act.timeScale = timeScale;
      return act;
    }
    const prev = this.currentAction;
    const loop = o.loop ?? true;
    act.reset();
    act.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    act.clampWhenFinished = o.clamp ?? !loop;
    act.timeScale = timeScale;
    act.enabled = true;
    act.setEffectiveWeight(1);
    if (prev && prev !== act) {
      if (fade > 0) act.crossFadeFrom(prev, fade, false);
      else prev.stop();
    }
    act.play();
    this.current = name;
    this.currentAction = act;
    return act;
  }

  /** Current clip time in seconds (0 if not playing). */
  clipTime(name) {
    const a = this.actions[name];
    return a && this.current === name ? a.time : 0;
  }

  update(dt) {
    if (this.mixer) this.mixer.update(dt);
  }

  // ------------------------------------------------------------ prop attachment
  /**
   * Attach a prop rigidly to a bone, positioned with a character-space offset
   * measured from the bone's rest position: offset = [x,y,z] in metres (model
   * faces +Z, up +Y), euler = [x,y,z] radians, scale = number.
   */
  attachProp(boneName, object, { offset = [0, 0, 0], rotation = [0, 0, 0], scale = 1 } = {}) {
    const at = { boneName, object, offset, rotation, scale, done: false };
    this._attachments.push(at);
    if (this.ready) this._placeAttachment(at);
    return at;
  }

  _placeAttachment(at) {
    if (at.done) return;
    const bone = this.bones[at.boneName];
    if (!bone) { console.warn('[character] missing bone for prop', at.boneName); return; }
    // everything below is in the character-root's own space, so the placement is
    // independent of where the fighter currently stands
    this.root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const boneInRoot = new THREE.Matrix4().multiplyMatrices(rootInv, bone.matrixWorld);
    const bonePos = new THREE.Vector3().setFromMatrixPosition(boneInRoot);
    const target = new THREE.Vector3(
      bonePos.x + at.offset[0],
      bonePos.y + at.offset[1],
      bonePos.z + at.offset[2],
    );
    // desired rest matrix relative to the root: T(target) * R(euler) * S(scale)
    const want = new THREE.Matrix4().compose(
      target,
      _tmpQ.setFromEuler(_tmpE.set(at.rotation[0], at.rotation[1], at.rotation[2])),
      _tmpS.setScalar(at.scale),
    );
    // convert into the bone's local frame
    const local = new THREE.Matrix4().copy(boneInRoot).invert().multiply(want);
    local.decompose(at.object.position, at.object.quaternion, at.object.scale);
    at.object.matrixAutoUpdate = true;
    bone.add(at.object);
    at.done = true;
  }

  setVisible(v) { this.root.visible = v; }

  dispose() {
    try { this.mixer?.stopAllAction(); } catch { /* ignore */ }
    for (const m of this.materials) m.dispose?.();
    this.materials.length = 0;
    this.root.removeFromParent();
  }
}

/** Rest position (character space) of a bone, available once the variant is loaded. */
export function boneRestPos(variant, boneName) {
  const a = _assets[variant];
  if (!a) return null;
  const rest = restPoseWorld(a.template);
  return rest[boneName] ? rest[boneName].clone() : null;
}
