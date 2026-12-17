// First-person arena combatant: movement, dodge, parry, focus and the draw-and-loose
// loop, plus a procedural first-person bow rig with
// leather-wrapped riser, lacquered recurve limbs, gold fittings, moving
// string and nocked arrow.

import * as THREE from 'three';
import { PLAYER_STATE } from './state.js';
import { clamp, damp, lerp, smoothstep } from '../core/math.js';
import { MeshMerger } from '../core/merge.js';

export const BOW_TIP_Y = 0.84;
export const BOW_TIP_Z = 0.07;
const DRAW_TIME = 0.85;
const MAX_HOLD = 1.7;
const BASE_FOV = 72;

function makeTaperedTube(curve, radiusFn, tubular = 48, radial = 10) {
  const frames = curve.computeFrenetFrames(tubular, false);
  const pos = [], norm = [], uv = [], idx = [];
  const P = new THREE.Vector3();
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    curve.getPointAt(t, P);
    const r = radiusFn(t);
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const cx = Math.cos(a), sy = Math.sin(a);
      const nx = N.x * cx + B.x * sy;
      const ny = N.y * cx + B.y * sy;
      const nz = N.z * cx + B.z * sy;
      pos.push(P.x + nx * r, P.y + ny * r, P.z + nz * r);
      norm.push(nx, ny, nz);
      uv.push(j / radial, t);
    }
  }
  for (let i = 0; i < tubular; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = (i + 1) * (radial + 1) + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

export class Player {
  constructor(scene, camera, options = {}) {
    this.scene = scene;
    this.camera = camera;
    this.options = options;
    this.hud = options.hud;
    this.fx = options.fx;
    this.audio = options.audio;
    this.onEvent = options.onEvent || (() => {});

    // Stats
    this.hp = 100; this.maxHp = 100;
    this.prana = 100; this.maxPrana = 100;
    this.focusEnergy = 0; this.maxFocusEnergy = 100;
    this.momentum = 0; this.maxMomentum = 100;
    this.comboTimer = 0;
    this.dead = false;

    // State
    this.state = PLAYER_STATE.IDLE;
    this.stateT = 0;
    this.drawT = 0;
    this.drawHeld = false;
    this.drawTime = 0;
    this.focused = false;
    this.focusMeter = 0;
    this.releaseKick = 0;
    this.pendingRelease = null;

    // Camera
    this.pos = camera.position;
    this.pos.set(0, 1.7, 14);
    this.yaw = 0;            // facing -Z (toward the rival)
    this.pitch = 0;
    this.camShake = 0;
    this.fovPunch = 0;
    this.fov = BASE_FOV;
    this.bobPhase = 0;
    this.bobAmt = 0;
    this.stepT = 0;

    // Movement
    this.vel = new THREE.Vector3();
    this.speed = 5.2;
    this.focusSpeed = 2.6;
    this.radius = 43;

    // Dodge / parry
    this.dodgeT = 0;
    this.dodgeCooldown = 0;
    this.dodgeDir = new THREE.Vector3();
    this.invulnerable = 0;
    this.parryTimer = 0;
    this.parryAge = 99;
    this.parryCooldown = 0;
    this.parryKick = 0;
    this._wasLeft = false;

    this.camera.rotation.order = 'YXZ';
    this.camera.fov = BASE_FOV;
    this.camera.updateProjectionMatrix();
    if (!this.camera.parent) scene.add(this.camera);

    this._buildViewRig();
    this._applyCamera();
  }

  // ================================================================ FP rig
  _buildViewRig() {
    const M = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...opts });
    const skin = M(0x8a5a3a, { roughness: 0.58 });
    const skinDark = M(0x6f452b, { roughness: 0.62 });
    const leather = M(0x36231a, { roughness: 0.72 });
    const leather2 = M(0x4a2c1a, { roughness: 0.65 });
    const wood = M(0x7c3d18, { roughness: 0.42, metalness: 0.12 });
    const woodDark = M(0x3d1f0f, { roughness: 0.5, metalness: 0.1 });
    const gold = M(0xe2b04a, { roughness: 0.28, metalness: 0.92 });
    const goldDim = M(0xa8782a, { roughness: 0.4, metalness: 0.85 });
    const steel = M(0xb9c2cc, { roughness: 0.22, metalness: 0.95 });
    const featherR = M(0xc23a1e, { roughness: 0.7, side: THREE.DoubleSide, emissive: 0x3a0c04, emissiveIntensity: 0.5 });
    const featherG = M(0xe8c06a, { roughness: 0.6, side: THREE.DoubleSide, emissive: 0x3a2a08, emissiveIntensity: 0.4 });
    const shaftMat = M(0xb98444, { roughness: 0.42, metalness: 0.25 });

    this.view = new THREE.Group();
    this.view.name = 'fp-rig';
    this.camera.add(this.view);

    const bowRoot = new THREE.Group();
    bowRoot.name = 'arena-bow';
    bowRoot.scale.setScalar(0.44);
    this.bowRoot = bowRoot;
    this.view.add(bowRoot);

    // Everything rigid on the bow + bow hand lives in bowRoot local space and is
    // merged into one mesh per material (~65 tiny meshes -> 8 draws).
    const bow = new MeshMerger();
    const Z_AXIS = new THREE.Vector3(0, 0, 1);

    // ---- Riser (grip section): thick curved spine
    const riserCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.17, 0.012),
      new THREE.Vector3(0, -0.08, 0.0),
      new THREE.Vector3(0, 0.0, 0.004),
      new THREE.Vector3(0, 0.08, 0.0),
      new THREE.Vector3(0, 0.17, 0.012),
    ]);
    bow.add(woodDark, makeTaperedTube(riserCurve, (t) => 0.034 + 0.014 * Math.sin(t * Math.PI), 24, 14));

    // Leather grip wrap
    bow.add(leather, new THREE.CylinderGeometry(0.043, 0.043, 0.19, 18, 8), 0, -0.005, 0.002, 0.02, 0, 0);
    for (let i = 0; i < 7; i++) {
      bow.add(leather2, new THREE.TorusGeometry(0.044, 0.0045, 6, 20), 0, -0.075 + i * 0.025, 0.002, Math.PI / 2, 0, 0.2);
    }
    // Gold collar rings on the riser
    for (const y of [-0.125, 0.105]) {
      bow.add(gold, new THREE.TorusGeometry(0.038, 0.011, 10, 22), 0, y, 0.003, Math.PI / 2, 0, 0);
    }
    // Arrow shelf + rest
    bow.add(goldDim, new THREE.BoxGeometry(0.055, 0.028, 0.09), 0.045, 0.085, -0.012, 0, 0, -0.12);
    bow.add(steel, new THREE.CylinderGeometry(0.009, 0.009, 0.085, 8), 0.068, 0.105, -0.045, Math.PI / 2, 0, 0);

    // ---- Limbs: upper & lower recurve, tapered
    const mkLimb = (sign) => {
      const pts = [
        new THREE.Vector3(0, sign * 0.155, 0.014),
        new THREE.Vector3(0, sign * 0.27, 0.022),
        new THREE.Vector3(0, sign * 0.43, 0.006),
        new THREE.Vector3(0, sign * 0.58, -0.022),
        new THREE.Vector3(0, sign * 0.72, -0.012),
        new THREE.Vector3(0, sign * 0.80, 0.032),
        new THREE.Vector3(0, sign * BOW_TIP_Y, BOW_TIP_Z),
      ];
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
      bow.add(wood, makeTaperedTube(curve, (t) => 0.031 * (1 - t * 0.68) + 0.004, 56, 12));

      // Recurve flare strip (dark underlay)
      const underCurve = new THREE.CatmullRomCurve3(pts.map((p, i) => new THREE.Vector3(p.x + 0.002, p.y, p.z - 0.022 * Math.sin((i / (pts.length - 1)) * Math.PI))), false, 'catmullrom', 0.5);
      bow.add(woodDark, makeTaperedTube(underCurve, (t) => 0.014 * (1 - t * 0.5), 30, 8));

      // Gold bands along limb
      for (const tt of [0.14, 0.34, 0.56, 0.76]) {
        const p = curve.getPointAt(tt);
        const tan = curve.getTangentAt(tt).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(Z_AXIS, tan);
        bow.addQ(gold, new THREE.TorusGeometry(0.031 * (1 - tt * 0.68) + 0.007, 0.0065, 8, 18), p.x, p.y, p.z, q);
      }
      // Tip cap + string nock
      const tip = curve.getPointAt(1);
      bow.add(gold, new THREE.SphereGeometry(0.022, 12, 10), tip.x, tip.y, tip.z);
      bow.add(goldDim, new THREE.ConeGeometry(0.015, 0.05, 10), tip.x, tip.y + sign * 0.012, tip.z + 0.012, sign * 0.5, 0, 0);
    };
    mkLimb(1);
    mkLimb(-1);

    // Grip tip ornaments (small carved gold sun discs)
    for (const y of [-0.165, 0.165]) {
      bow.add(gold, new THREE.CylinderGeometry(0.026, 0.026, 0.012, 16), 0, y, -0.02, Math.PI / 2 - 0.3, 0, 0);
    }

    // ---- Left hand (bow hand) + forearm, in bowRoot space
    const leftHand = new THREE.Group();
    bowRoot.add(leftHand);
    this.leftHand = leftHand;
    bow.add(skin, new THREE.SphereGeometry(0.085, 18, 14), 0.012, -0.02, 0.055, 0, 0, 0, 0.9, 1.25, 0.72);
    for (let i = 0; i < 4; i++) {
      const y = 0.062 - i * 0.042;
      bow.add(skin, new THREE.CapsuleGeometry(0.023, 0.095, 6, 10), -0.028, y, 0.018, 0, 0.28, Math.PI / 2 - 0.25);
      bow.add(skin, new THREE.CapsuleGeometry(0.021, 0.045, 6, 10), -0.066, y - 0.004, -0.018, 0.6, 0, 0.3);
      bow.add(skin, new THREE.SphereGeometry(0.027, 10, 8), -0.012, y + 0.004, 0.05);
    }
    bow.add(skin, new THREE.CapsuleGeometry(0.026, 0.085, 6, 10), 0.04, 0.058, 0.012, 0.5, 0, -0.5);
    bow.add(skin, new THREE.CapsuleGeometry(0.058, 0.14, 8, 14), -0.055, -0.115, 0.14, 0.85, -0.15, 0.55);
    bow.add(skin, new THREE.CylinderGeometry(0.062, 0.085, 0.52, 18), -0.14, -0.31, 0.36, 0.86, 0, 0.42);
    bow.add(gold, new THREE.CylinderGeometry(0.073, 0.082, 0.3, 18, 1), -0.105, -0.225, 0.275, 0.86, 0, 0.42);
    for (const dy of [-0.11, 0.11]) {
      bow.add(goldDim, new THREE.TorusGeometry(0.076, 0.012, 8, 20), -0.105 + dy * 0.45, -0.225 - dy * 0.28, 0.275 + dy * 0.28, 0.86 + Math.PI / 2, 0, 0.42);
    }
    bow.build(bowRoot, { name: 'arena-bow', castShadow: false, receiveShadow: false });

    // ---- String: two segments tip->nock, drawn in view (camera) space so the
    // draw hand can pull back to the cheek while the bow stays at screen-left
    const stringMat = new THREE.MeshBasicMaterial({ color: 0xfff1d2 });
    const strGeo = new THREE.CylinderGeometry(0.0017, 0.0017, 1, 5, 1);
    strGeo.translate(0, 0.5, 0); // origin at base, extends +Y
    this.stringA = new THREE.Mesh(strGeo, stringMat);
    this.stringB = new THREE.Mesh(strGeo.clone(), stringMat);
    this.stringA.frustumCulled = false; this.stringB.frustumCulled = false;
    this.view.add(this.stringA, this.stringB);
    this._tipULocal = new THREE.Vector3(0, BOW_TIP_Y, BOW_TIP_Z);
    this._tipLLocal = new THREE.Vector3(0, -BOW_TIP_Y, BOW_TIP_Z);
    this._nockLocal = new THREE.Vector3(0, 0.045, 0.07);

    // ---- Arrow (view space, origin at nock, points along -Z)
    const arrow = new THREE.Group();
    this.arrowMesh = arrow;
    arrow.frustumCulled = false;
    this.view.add(arrow);
    const ab = new MeshMerger();
    ab.add(shaftMat, new THREE.CylinderGeometry(0.005, 0.005, 0.94, 8), 0, 0, -0.45, Math.PI / 2, 0, 0);
    ab.add(steel, new THREE.ConeGeometry(0.021, 0.13, 4), 0, 0, -0.972, -Math.PI / 2, 0, 0);
    ab.add(gold, new THREE.CylinderGeometry(0.0078, 0.0078, 0.02, 8), 0, 0, -0.9, Math.PI / 2, 0, 0);
    ab.add(gold, new THREE.CylinderGeometry(0.0065, 0.0065, 0.03, 8), 0, 0, 0.012, Math.PI / 2, 0, 0);
    // swept feather vanes built directly along the arrow axis
    const makeVanes = (angles) => {
      const P = [], I = [];
      const rows = 4, cols = 2;
      for (const a of angles) {
        const cx = Math.cos(a), cy = Math.sin(a);
        const start = P.length / 3;
        for (let s = 0; s <= rows; s++) {
          const t = s / rows;
          const z = -0.015 - t * 0.16;
          const h = 0.004 + 0.029 * Math.pow(Math.sin(Math.pow(t, 0.8) * Math.PI), 0.85) * (0.6 + 0.4 * t);
          for (let w = 0; w <= cols; w++) {
            const k = w / cols;
            const r = 0.0052 + h * k;
            P.push(cx * r, cy * r, z - k * 0.03 * t);
          }
        }
        for (let s = 0; s < rows; s++) for (let w = 0; w < cols; w++) {
          const q = start + s * (cols + 1) + w;
          I.push(q, q + cols + 1, q + 1, q + cols + 1, q + cols + 2, q + 1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setIndex(I);
      g.computeVertexNormals();
      return g;
    };
    ab.add(featherR, makeVanes([Math.PI / 2, Math.PI / 2 + Math.PI * 2 / 3]));
    ab.add(featherG, makeVanes([Math.PI / 2 + Math.PI * 4 / 3]));
    const arrowMeshes = ab.build(arrow, { name: 'arrow' });
    for (const m of arrowMeshes) m.frustumCulled = false;
    arrow.visible = false;

    // ---- Right hand (draw hand) + forearm, view space; moved to the nock each frame
    const rightHand = new THREE.Group();
    this.rightHand = rightHand;
    this.view.add(rightHand);
    const elbowDir = new THREE.Vector3(0.60, -0.64, 0.48).normalize();
    const upY = new THREE.Vector3(0, 1, 0);
    const qFore = new THREE.Quaternion().setFromUnitVectors(upY, elbowDir);
    const qRing = new THREE.Quaternion().setFromUnitVectors(Z_AXIS, elbowDir);
    const rb = new MeshMerger();
    rb.add(skin, new THREE.SphereGeometry(0.026, 16, 12), 0.01, -0.002, 0.016, 0, 0, 0, 0.88, 1.12, 0.95);
    for (let i = 0; i < 4; i++) {
      const yy = 0.026 - i * 0.0165;
      const zz = 0.006 - Math.abs(i - 0.5) * 0.005;
      rb.add(skin, new THREE.SphereGeometry(0.0105, 10, 8), 0.02, yy, zz + 0.006);
      rb.add(skin, new THREE.CapsuleGeometry(0.0088, 0.022, 5, 9), 0.024, yy - 0.001, zz - 0.01, -0.5, 0.2, -0.12);
      rb.add(skinDark, new THREE.CapsuleGeometry(0.0078, 0.016, 5, 9), 0.012, yy - 0.002, zz - 0.026, -1.3, 0.08, 0.28);
    }
    rb.add(skin, new THREE.CapsuleGeometry(0.0098, 0.024, 5, 9), 0.004, 0.031, 0.004, 0.4, 0.3, -1.0);
    rb.add(skin, new THREE.SphereGeometry(0.026, 12, 10), 0.022, -0.024, 0.036, 0, 0, 0, 0.9, 1.02, 1.08);
    rb.addQ(skin, new THREE.CylinderGeometry(0.031, 0.023, 0.3, 16), elbowDir.x * 0.145, elbowDir.y * 0.145, elbowDir.z * 0.145, qFore);
    rb.addQ(leather2, new THREE.CylinderGeometry(0.032, 0.0265, 0.15, 16), elbowDir.x * 0.082, elbowDir.y * 0.082, elbowDir.z * 0.082, qFore);
    for (const d of [0.02, 0.148]) {
      rb.addQ(gold, new THREE.TorusGeometry(0.0315, 0.0045, 6, 18), elbowDir.x * d, elbowDir.y * d, elbowDir.z * d, qRing);
    }
    rb.build(rightHand, { name: 'draw-hand' });
    rightHand.visible = false;

    // gentle fill light for the first-person rig only
    this.viewLight = new THREE.PointLight(0xffe4bc, 0.14, 2.2, 2);
    this.viewLight.position.set(0.14, 0.22, 0.08);
    this.view.add(this.viewLight);

    // ---- Parry focus glow arc (short-lived shield flash in front of camera)
    const arcGeo = new THREE.RingGeometry(0.45, 0.56, 40, 1, Math.PI * 0.15, Math.PI * 0.7);
    const arcMat = new THREE.MeshBasicMaterial({
      color: 0xffd27a, transparent: true, opacity: 0, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    });
    this.parryArc = new THREE.Mesh(arcGeo, arcMat);
    this.parryArc.position.set(0, 0.0, -0.62);
    this.parryArc.rotation.z = Math.PI * 0.575;
    this.parryArc.renderOrder = 30;
    this.view.add(this.parryArc);

    this._restPos = new THREE.Vector3(-0.40, -0.38, -0.68);
    this._aimPos = new THREE.Vector3(-0.36, -0.28, -0.68);
    this._restRot = new THREE.Euler(-0.04, -0.05, -0.58);
    this._aimRot = new THREE.Euler(0.05, -0.14, -0.34);
    this._drawNock = new THREE.Vector3(0.185, -0.185, -0.54);
    this._aimPoint = new THREE.Vector3(0.015, 0.06, -2.6);
    this._fwd = new THREE.Vector3(0, 0, -1);
    this._bowPos = new THREE.Vector3().copy(this._restPos);
    this._bowRot = new THREE.Euler().copy(this._restRot);
    bowRoot.position.copy(this._bowPos);
    bowRoot.rotation.copy(this._bowRot);
    this._setString(0, 0);
  }

  _setSegment(mesh, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz) || 0.0001;
    mesh.position.copy(a);
    mesh.scale.set(1, len, 1);
    this._v1 = this._v1 || new THREE.Vector3();
    this._v1.set(dx / len, dy / len, dz / len);
    mesh.quaternion.setFromUnitVectors(this._up || (this._up = new THREE.Vector3(0, 1, 0)), this._v1);
  }

  _setString(draw = 0, kick = 0) {
    this.bowRoot.updateMatrix();
    const m = this.bowRoot.matrix;
    const tipU = (this._vA || (this._vA = new THREE.Vector3())).copy(this._tipULocal).applyMatrix4(m);
    const tipL = (this._vB || (this._vB = new THREE.Vector3())).copy(this._tipLLocal).applyMatrix4(m);
    const rest = (this._vC || (this._vC = new THREE.Vector3())).copy(this._nockLocal).applyMatrix4(m);
    const dk = clamp(draw, 0, 1);
    const nock = (this._vD || (this._vD = new THREE.Vector3())).copy(rest).lerp(this._drawNock, dk);
    if (kick > 0.001) nock.z += Math.sin(kick * Math.PI) * 0.04 * (1 - kick);
    this._setSegment(this.stringA, tipU, nock);
    this._setSegment(this.stringB, tipL, nock);

    const dir = (this._vE || (this._vE = new THREE.Vector3())).copy(this._aimPoint).sub(nock).normalize();
    this.arrowMesh.position.copy(nock);
    (this._q || (this._q = new THREE.Quaternion())).setFromUnitVectors(this._fwd, dir);
    this.arrowMesh.quaternion.copy(this._q);
    const show = draw > 0.015;
    this.arrowMesh.visible = show;
    this.rightHand.visible = show;
    if (show) this.rightHand.position.copy(nock);
  }

  // ================================================================ camera
  _applyCamera() {
    const sh = this.camShake;
    const jx = sh > 0.001 ? (Math.sin(this._t * 71.3) + Math.sin(this._t * 41.7) * 0.6) * sh * 0.012 : 0;
    const jy = sh > 0.001 ? (Math.cos(this._t * 63.1) + Math.sin(this._t * 47.3) * 0.5) * sh * 0.012 : 0;
    const roll = sh > 0.001 ? Math.sin(this._t * 53.7) * sh * 0.014 : 0;
    this.camera.rotation.set(this.pitch + jx, this.yaw + jy, roll);
    this.camera.position.copy(this.pos);
  }

  look(dx, dy) {
    const sens = 0.0022 * (this.focused ? 0.55 : 1);
    this.yaw -= dx * sens;
    this.pitch -= dy * sens;
    this.pitch = clamp(this.pitch, -1.35, 1.35);
  }

  forward() {
    const cp = Math.cos(this.pitch);
    return new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  muzzle() {
    const f = this.forward();
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const origin = this.camera.position.clone().addScaledVector(f, 0.65).addScaledVector(right, 0.1);
    origin.y -= 0.06;
    return origin;
  }

  // ================================================================ actions
  spendFocus(amount) {
    if (this.focusEnergy < amount) return false;
    this.focusEnergy -= amount;
    return true;
  }

  addMomentum(amount) {
    this.momentum = Math.min(this.maxMomentum, this.momentum + amount);
    this.comboTimer = 3.0;
  }

  addFocus(amount) {
    this.focusEnergy = Math.min(this.maxFocusEnergy, this.focusEnergy + amount);
  }

  takeDamage(amount, opts = {}) {
    if (this.dead) return;
    if (this.invulnerable > 0) return;
    this.hp = Math.max(0, this.hp - amount);
    this.camShake = Math.max(this.camShake, 0.9);
    this.fovPunch = -3;
    this.dodgeCooldown = Math.max(this.dodgeCooldown, 0.1);
    this.onEvent('playerHit', { amount });
    if (this.hp <= 0) {
      this.dead = true;
      this.state = PLAYER_STATE.DEAD;
    }
  }

  // ================================================================ update
  update(dt, input) {
    this._t = (this._t || 0) + dt;
    this.stateT += dt;
    const pressed = (c) => input?.wasPressed?.(c);
    const down = (c) => input?.isDown?.(c);
    const mL = input?.mouse?.left;
    const mR = input?.mouse?.right;

    // ---- timers
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    this.parryCooldown = Math.max(0, this.parryCooldown - dt);
    if (this.parryTimer > 0) { this.parryTimer = Math.max(0, this.parryTimer - dt); this.parryAge += dt; }
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    this.comboTimer = Math.max(0, this.comboTimer - dt);
    if (this.comboTimer <= 0) this.momentum = Math.max(0, this.momentum - dt * 14);
    this.releaseKick = Math.max(0, this.releaseKick - dt * 4.5);
    this.parryKick = Math.max(0, this.parryKick - dt * 3.5);
    this.camShake = Math.max(0, this.camShake - dt * 2.6);

    // ---- focus / zoom
    const wantFocus = (down('ShiftLeft') || down('ShiftRight')) && this.drawT > 0.05;
    this.focused = wantFocus;
    this.focusMeter = damp(this.focusMeter, this.focused ? 100 : 0, 8, dt);

    // ---- draw & release
    if (mL && !this._wasLeft && !this.dead) {
      this.drawHeld = true;
      this.state = PLAYER_STATE.DRAW;
      this.onEvent('bowDraw');
    }
    this._wasLeft = !!mL;

    if (this.drawHeld) {
      if (mL && !this.dead) {
        this.drawTime += dt;
        // build charge quickly, then strain slightly after holding too long
        let target = clamp(this.drawTime / DRAW_TIME, 0, 1);
        target = target * target * (3 - 2 * target);
        if (this.drawTime > MAX_HOLD) target = Math.max(0.6, target - (this.drawTime - MAX_HOLD) * 0.35);
        this.drawT = target;
      } else {
        // released
        const power = clamp(this.drawT, 0, 1);
        this.drawHeld = false;
        if (power > 0.12 && !this.dead) {
          const f = this.forward();
          // small spread, tightened by focus
          const spread = (1 - power * 0.7) * (this.focused ? 0.0025 : 0.009);
          f.x += (Math.random() - 0.5) * spread * 2;
          f.y += (Math.random() - 0.5) * spread * 2;
          f.z += (Math.random() - 0.5) * spread * 2;
          f.normalize();
          this.pendingRelease = { origin: this.muzzle(), dir: f, power };
          this.releaseKick = 1;
          this.fovPunch = -2.5 - power * 2.5;
          this.camShake = Math.max(this.camShake, 0.35 + power * 0.35);
          this.onEvent('bowRelease', { power });
        }
        this.drawT = 0;
        this.drawTime = 0;
        if (this.state === PLAYER_STATE.DRAW) this.state = PLAYER_STATE.IDLE;
      }
    } else {
      this.drawT = Math.max(0, this.drawT - dt * 6);
    }

    // ---- parry
    if ((mR || pressed('KeyF')) && this.parryCooldown <= 0 && !this.dead) {
      this.parryCooldown = 0.55;
      this.parryTimer = 0.34;
      this.parryAge = 0;
      this.parryKick = 1;
      this.onEvent('parry', {});
    }

    // ---- movement input
    let ix = 0, iz = 0;
    if (!this.dead) {
      if (down('KeyW') || down('ArrowUp')) iz += 1;
      if (down('KeyS') || down('ArrowDown')) iz -= 1;
      if (down('KeyD') || down('ArrowRight')) ix += 1;
      if (down('KeyA') || down('ArrowLeft')) ix -= 1;
    }
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let wx = fx * iz + rx * ix;
    let wz = fz * iz + rz * ix;
    const wl = Math.hypot(wx, wz);
    if (wl > 0.001) { wx /= wl; wz /= wl; }

    // dodge
    if (pressed('Space') && this.dodgeCooldown <= 0 && !this.dead) {
      this.dodgeCooldown = 0.85;
      this.dodgeT = 0.26;
      this.invulnerable = Math.max(this.invulnerable, 0.32);
      if (wl > 0.001) this.dodgeDir.set(wx, 0, wz);
      else this.dodgeDir.set(-fx, 0, -fz);
      this.onEvent('dodge');
      this.fovPunch = 5;
    }

    const moveSpeed = this.focused ? this.focusSpeed : this.speed;
    let targetVx = wx * moveSpeed, targetVz = wz * moveSpeed;
    if (this.dodgeT > 0) {
      this.dodgeT -= dt;
      const k = clamp(this.dodgeT / 0.26, 0, 1);
      const ds = 14 * (0.35 + k * 0.65);
      targetVx = this.dodgeDir.x * ds;
      targetVz = this.dodgeDir.z * ds;
    }
    this.vel.x = damp(this.vel.x, targetVx, this.dodgeT > 0 ? 22 : 11, dt);
    this.vel.z = damp(this.vel.z, targetVz, this.dodgeT > 0 ? 22 : 11, dt);

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // arena bounds
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > this.radius) {
      this.pos.x *= this.radius / r;
      this.pos.z *= this.radius / r;
    }
    this.options.arena?.resolveXZ(this.pos, 0.48);
    const resolvedR = Math.hypot(this.pos.x, this.pos.z);
    if (resolvedR > this.radius) {
      this.pos.x *= this.radius / resolvedR;
      this.pos.z *= this.radius / resolvedR;
    }

    // footstep bob
    const spd = Math.hypot(this.vel.x, this.vel.z);
    this.bobAmt = damp(this.bobAmt, clamp(spd / this.speed, 0, 1.4), 9, dt);
    this.bobPhase += dt * (5.2 + spd * 0.9);
    const bobY = Math.sin(this.bobPhase * 2) * 0.035 * this.bobAmt * (1 - this.drawT * 0.5);
    this.pos.y = 1.7 + bobY;

    // ---- camera fov
    const zoom = this.focused ? -16 : clamp(this.drawT * 4, 0, 4);
    this.fov = damp(this.fov, BASE_FOV + zoom, 8, dt);
    this.fovPunch = damp(this.fovPunch, 0, 7, dt);
    const newFov = this.fov + this.fovPunch;
    if (Math.abs(newFov - this.camera.fov) > 0.01) {
      this.camera.fov = newFov;
      this.camera.updateProjectionMatrix();
    }

    this._applyCamera();
    this._updateRig(dt, spd);
  }

  _updateRig(dt, spd) {
    const draw = this.drawT;
    const drawK = smoothstep(0.0, 0.45, draw);
    // position / rotation blend rest -> aim
    const px = lerp(this._restPos.x, this._aimPos.x, drawK);
    const py = lerp(this._restPos.y, this._aimPos.y, drawK);
    const pz = lerp(this._restPos.z, this._aimPos.z, drawK);

    const tt = this._t || 0;
    const breatheY = Math.sin(tt * 1.5) * 0.006;
    const breatheX = Math.cos(tt * 1.05) * 0.005;
    const bobX = Math.cos(this.bobPhase) * 0.012 * this.bobAmt * (1 - drawK * 0.6);
    const bobY = Math.sin(this.bobPhase * 2) * 0.009 * this.bobAmt * (1 - drawK * 0.6);
    // strain wobble at full draw
    const strain = draw > 0.92 ? (1 - draw) * 0 : (draw > 0.75 ? (draw - 0.75) * 4 : 0);
    const wob = Math.sin(tt * 7.3) * 0.004 * strain + Math.sin(tt * 11.1) * 0.002 * strain;

    const kick = this.releaseKick;
    const parryK = smoothstep(0, 0.35, this.parryKick);

    this._bowPos.set(
      px + breatheX + bobX + wob + kick * 0.03 - parryK * 0.06,
      py + breatheY + bobY + wob * 0.7 + kick * 0.045 + parryK * 0.06,
      pz + kick * 0.06
    );
    this.bowRoot.position.lerp(this._bowPos, Math.min(1, dt * 16));

    const rx = lerp(this._restRot.x, this._aimRot.x, drawK) - kick * 0.16;
    const ry = lerp(this._restRot.y, this._aimRot.y, drawK) + parryK * 0.5 + Math.sin(tt * 0.7) * 0.02 * (1 - drawK);
    const rz = lerp(this._restRot.z, this._aimRot.z, drawK) + kick * 0.06 + parryK * 0.7 + wob * 3;
    this._bowRot.set(rx, ry, rz);
    this.bowRoot.rotation.x = damp(this.bowRoot.rotation.x, rx, 16, dt);
    this.bowRoot.rotation.y = damp(this.bowRoot.rotation.y, ry, 16, dt);
    this.bowRoot.rotation.z = damp(this.bowRoot.rotation.z, rz, 16, dt);

    // string pull & arrow visibility
    this._setString(draw, kick);

    // parry shield flash
    if (this.parryTimer > 0) {
      const k = 1 - this.parryTimer / 0.34;
      this.parryArc.material.opacity = Math.sin(clamp(k, 0, 1) * Math.PI) * 0.9;
      this.parryArc.scale.setScalar(0.85 + k * 0.55);
      this.parryArc.rotation.z = Math.PI * 0.575 - k * 0.6;
    } else {
      this.parryArc.material.opacity = 0;
    }
  }
}
