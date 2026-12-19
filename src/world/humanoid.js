// Procedural humanoid rig builder. Each character is assembled from primitive
// meshes parented to pivot groups (hips -> spine -> chest -> shoulders ->
// elbows, hips -> thighs -> knees). The pivots are driven by the animation
// code in fighter.js, which gives us cheap, fully-controlled
// animation without external GLB assets.

import * as THREE from 'three';

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, ...opts });
}

// ---- procedural micro-normal maps (shared by every character) -------------
const _micro = {};
function microNormal(kind) {
  if (_micro[kind]) return _micro[kind];
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const hash = (x, y) => {
    let n = (x * 374761393 + y * 668265263) | 0;
    n = (n ^ (n >> 13)) * 1274126177 | 0;
    return ((n ^ (n >> 16)) >>> 0) / 4294967295;
  };
  const height = (x, y) => {
    x = (x + S) % S; y = (y + S) % S;
    if (kind === 'fabric') {
      // basket weave: alternating warp/weft threads
      const wx = (x >> 1) % 4 < 2 ? 1 : 0;
      const wy = (y >> 1) % 4 < 2 ? 1 : 0;
      const weave = (x + y) % 8 < 4 ? wx : wy;
      return weave * 0.75 + hash(x >> 2, y >> 2) * 0.25;
    }
    if (kind === 'leather') {
      return hash(x >> 1, y >> 1) * 0.6 + hash(x >> 3, y >> 3) * 0.4;
    }
    // skin: fine pores + gentle grain
    return hash(x, y) * 0.45 + hash(x >> 2, y >> 2) * 0.35 + 0.2;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = height(x + 1, y) - height(x - 1, y);
    const dy = height(x, y + 1) - height(x, y - 1);
    const nx = -dx * 2.2, ny = -dy * 2.2, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const i = (y * S + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(kind === 'skin' ? 2 : 4, kind === 'skin' ? 2 : 4);
  _micro[kind] = t;
  return t;
}

// ---- shared soft contact-shadow blob --------------------------------------
let _blobGeo = null, _blobMat = null, _blobTex = null;
export function makeBlobShadow() {
  if (!_blobTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 6, 64, 64, 62);
    gr.addColorStop(0, 'rgba(0,0,0,0.60)');
    gr.addColorStop(0.55, 'rgba(0,0,0,0.26)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    _blobTex = new THREE.CanvasTexture(c);
    _blobGeo = new THREE.PlaneGeometry(1, 1);
    _blobGeo.rotateX(-Math.PI / 2);
    _blobMat = new THREE.MeshBasicMaterial({ map: _blobTex, transparent: true, opacity: 0.8, depthWrite: false, color: 0x000000 });
  }
  const m = new THREE.Mesh(_blobGeo, _blobMat);
  m.userData.noShadow = true;
  m.renderOrder = 1;
  m.scale.setScalar(1.15);
  return m;
}

export function buildHumanoid({
  skin = 0x9a6a44,
  cloth = 0xd9b25e,
  cloth2 = 0x8f2f22,
  hair = 0x141210,
  scale = 1,
  crown = true,
  quiver = true,
  bowColor = 0x6b4423,
  isBoss = false,
} = {}) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.scale.setScalar(scale);
  root.add(body);

  const skinMat = mat(skin, { roughness: 0.60, normalMap: microNormal('skin'), normalScale: new THREE.Vector2(0.3, 0.3) });
  const clothMat = mat(cloth, { roughness: 0.84, side: THREE.DoubleSide, normalMap: microNormal('fabric'), normalScale: new THREE.Vector2(0.55, 0.55) });
  const cloth2Mat = mat(cloth2, { roughness: 0.82, normalMap: microNormal('fabric'), normalScale: new THREE.Vector2(0.5, 0.5) });
  const hairMat = mat(hair, { roughness: 0.48, normalMap: microNormal('leather'), normalScale: new THREE.Vector2(0.4, 0.4) });
  const goldMat = mat(0xd7a83b, { metalness: 0.92, roughness: 0.24, normalMap: microNormal('leather'), normalScale: new THREE.Vector2(0.14, 0.14) });
  const bowMat = mat(bowColor, { roughness: 0.52, normalMap: microNormal('leather'), normalScale: new THREE.Vector2(0.35, 0.35) });
  const stringMat = new THREE.LineBasicMaterial({ color: 0xe8ddc4 });

  // pelvis / hips
  const hips = new THREE.Group();
  hips.position.y = 1.0;
  body.add(hips);

  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.16, 6, 14), cloth2Mat);
  pelvis.rotation.z = Math.PI / 2;
  pelvis.scale.set(1, 1, 0.8);
  hips.add(pelvis);

  // dhoti skirt
  const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.72, 18, 3, true), clothMat);
  skirt.position.y = -0.32;
  skirt.rotation.y = 0.3;
  hips.add(skirt);

  // spine
  const spine = new THREE.Group();
  spine.position.y = 0.05;
  hips.add(spine);
  const belly = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.22, 6, 14), skinMat);
  belly.position.y = 0.22;
  belly.scale.set(1, 1, 0.75);
  spine.add(belly);
  // angavastra / sash
  const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.28, 16, 1, true), cloth2Mat);
  sash.position.y = 0.3;
  sash.rotation.z = 0.1;
  spine.add(sash);

  // chest
  const chest = new THREE.Group();
  chest.position.y = 0.44;
  spine.add(chest);
  const chestMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.26, 6, 16), skinMat);
  chestMesh.position.y = 0.14;
  chestMesh.scale.set(1.12, 1, 0.78);
  chest.add(chestMesh);
  // golden necklace / armour
  const necklace = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.026, 6, 18), goldMat);
  necklace.position.y = 0.32;
  necklace.rotation.x = Math.PI / 2 - 0.35;
  chest.add(necklace);
  const pendant = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), goldMat);
  pendant.position.set(0, 0.2, 0.19);
  chest.add(pendant);
  // layered outfit: diagonal uttariya band, waist knot, elite gold chest trim
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.66, 0.47), cloth2Mat);
  band.position.set(0.02, 0.14, 0);
  band.rotation.z = -0.55;
  chest.add(band);
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), clothMat);
  knot.position.set(0.2, 0.26, 0.12);
  spine.add(knot);
  if (crown) {
    const trim = new THREE.Mesh(new THREE.CylinderGeometry(0.228, 0.218, 0.07, 18, 1, true), goldMat);
    trim.position.y = 0.03;
    trim.scale.set(1.06, 1, 0.8);
    chest.add(trim);
  }
  if (isBoss) {
    // boss chest-plate (sun-forged armour)
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.21, 0.3, 12, 1, true), goldMat);
    plate.position.y = 0.16;
    plate.scale.set(1.05, 1, 0.82);
    chest.add(plate);
    const earRing = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 6, 14), goldMat);
    earRing.position.set(0, 0.45, 0);
    earRing.rotation.x = Math.PI / 2;
    chest.add(earRing);
  }

  // head
  const neck = new THREE.Group();
  neck.position.y = 0.36;
  chest.add(neck);
  const headMesh = new THREE.Group();
  neck.add(headMesh);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.145, 22, 18), skinMat);
  skull.position.y = 0.14;
  skull.scale.set(0.92, 1.05, 0.95);
  headMesh.add(skull);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 6), skinMat);
  nose.position.set(0, 0.12, 0.13);
  nose.rotation.x = Math.PI / 2;
  headMesh.add(nose);
  const hairMesh = new THREE.Mesh(new THREE.SphereGeometry(0.15, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
  hairMesh.position.y = 0.165;
  hairMesh.scale.set(1, 1.1, 1);
  headMesh.add(hairMesh);
  // eyes
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfff3dc });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x120c08 });
  const eyes = [];
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), eyeMat);
    eye.position.set(0.05 * sx, 0.15, 0.125);
    headMesh.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.011, 6, 6), pupilMat);
    pupil.position.set(0.05 * sx, 0.15, 0.143);
    headMesh.add(pupil);
    eyes.push({ eye, pupil });
  }
  // moustache / beard hint
  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.12, 6), hairMat);
  beard.position.set(0, 0.03, 0.12);
  beard.rotation.x = Math.PI;
  headMesh.add(beard);

  if (crown) {
    const circlet = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.014, 6, 20), goldMat);
    circlet.position.y = 0.24;
    circlet.rotation.x = Math.PI / 2;
    headMesh.add(circlet);
    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 6), goldMat);
    crest.position.set(0, 0.35, 0);
    headMesh.add(crest);
  }

  // arms
  const arms = {};
  for (const side of ['L', 'R']) {
    const sx = side === 'L' ? 1 : -1;
    const shoulder = new THREE.Group();
    shoulder.position.set(0.25 * sx, 0.24, 0);
    chest.add(shoulder);
    // pauldron
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), isBoss ? goldMat : cloth2Mat);
    pauldron.scale.set(1, 0.8, 1);
    shoulder.add(pauldron);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.24, 5, 10), skinMat);
    upper.position.y = -0.16;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.31;
    shoulder.add(elbow);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.22, 5, 10), skinMat);
    fore.position.y = -0.14;
    elbow.add(fore);
    // bracer
    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.06, 0.1, 12, 1, true), goldMat);
    bracer.position.y = -0.24;
    elbow.add(bracer);
    const hand = new THREE.Group();
    hand.position.y = -0.3;
    elbow.add(hand);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.05), skinMat);
    hand.add(palm);
    arms[side] = { shoulder, elbow, hand };
  }

  // legs
  const legs = {};
  for (const side of ['L', 'R']) {
    const sx = side === 'L' ? 1 : -1;
    const hip = new THREE.Group();
    hip.position.set(0.13 * sx, -0.05, 0);
    hips.add(hip);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.34, 6, 12), cloth2Mat);
    thigh.position.y = -0.24;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.46;
    hip.add(knee);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.34, 6, 12), skinMat);
    shin.position.y = -0.22;
    knee.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.24), cloth2Mat);
    foot.position.set(0, -0.44, 0.06);
    knee.add(foot);
    legs[side] = { hip, knee, foot };
  }

  // bow (held in left hand, drawn by right)
  const bow = new THREE.Group();
  const bowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.55, 0.12),
    new THREE.Vector3(0, 0.35, -0.02),
    new THREE.Vector3(0, 0, -0.08),
    new THREE.Vector3(0, -0.35, -0.02),
    new THREE.Vector3(0, -0.55, 0.12),
  ]);
  const bowMesh = new THREE.Mesh(new THREE.TubeGeometry(bowCurve, 24, 0.022, 6, false), bowMat);
  bow.add(bowMesh);
  // gold tips
  for (const yy of [0.55, -0.55]) {
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.1, 6), goldMat);
    tip.position.set(0, yy, 0.12);
    bow.add(tip);
  }
  const stringGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0.55, 0.12), new THREE.Vector3(0, 0, 0.02), new THREE.Vector3(0, -0.55, 0.12),
  ]);
  const stringLine = new THREE.Line(stringGeo, stringMat);
  bow.add(stringLine);
  bow.rotation.z = 0.15;
  // bow is held in the LEFT hand; the right hand draws the string
  arms.L.hand.add(bow);

  // arrow nocked (visible when drawn)
  const arrow = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.95, 5), mat(0xc9a46a));
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = 0.35;
  arrow.add(shaft);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.09, 6), goldMat);
  head.rotation.x = Math.PI / 2;
  head.position.z = 0.85;
  arrow.add(head);
  const fletch = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.12), cloth2Mat);
  fletch.position.z = -0.08;
  arrow.add(fletch);
  arrow.visible = false;
  bow.add(arrow);

  if (quiver) {
    const q = new THREE.Group();
    q.position.set(-0.18, 0.1, -0.2);
    q.rotation.z = 0.35;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.55, 8, 1, true), cloth2Mat);
    q.add(tube);
    for (let i = 0; i < 5; i++) {
      const a = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.6, 4), mat(0xc9a46a));
      a.position.set((i - 2) * 0.02, 0.2, (i % 2) * 0.03);
      q.add(a);
    }
    chest.add(q);
  }

  // soft contact shadow under the feet (a separate quad so it stays flat)
  const blob = makeBlobShadow();
  blob.position.y = 0.03;
  root.add(blob);

  // shadow casting (the blob quad is excluded)
  root.traverse((o) => { if (o.isMesh && !o.userData.noShadow) { o.castShadow = true; o.receiveShadow = true; } });

  return {
    root, body, hips, spine, chest, neck, head: headMesh,
    arms, legs, bow, arrow, string: stringGeo, eyes, blob,
    scale,
  };
}

// ---- archer bow prop (used by the Vampire Noble AI archers; the bow is
// attached to the right hand bone of the rigged GLB character) ---------------
export function makeBow({ color = 0x6b4423, gold = 0xd7a83b, cloth2 = 0x8f2f22 } = {}) {
  const bowMat = mat(color, { roughness: 0.52, normalMap: microNormal('leather'), normalScale: new THREE.Vector2(0.35, 0.35) });
  const goldMat = mat(gold, { metalness: 0.92, roughness: 0.24 });
  const fletchMat = mat(cloth2, { roughness: 0.82, side: THREE.DoubleSide });
  const stringMat = new THREE.LineBasicMaterial({ color: 0xe8ddc4 });
  const bow = new THREE.Group();
  const bowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.55, 0.12),
    new THREE.Vector3(0, 0.35, -0.02),
    new THREE.Vector3(0, 0, -0.08),
    new THREE.Vector3(0, -0.35, -0.02),
    new THREE.Vector3(0, -0.55, 0.12),
  ]);
  const bowMesh = new THREE.Mesh(new THREE.TubeGeometry(bowCurve, 24, 0.022, 6, false), bowMat);
  bow.add(bowMesh);
  for (const yy of [0.55, -0.55]) {
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.1, 6), goldMat);
    tip.position.set(0, yy, 0.12);
    bow.add(tip);
  }
  const stringGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0.55, 0.12), new THREE.Vector3(0, 0, 0.02), new THREE.Vector3(0, -0.55, 0.12),
  ]);
  const stringLine = new THREE.Line(stringGeo, stringMat);
  bow.add(stringLine);
  // nocked arrow (shown while aiming)
  const arrow = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.95, 5), mat(0xc9a46a));
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = 0.35;
  arrow.add(shaft);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.09, 6), goldMat);
  head.rotation.x = Math.PI / 2;
  head.position.z = 0.85;
  arrow.add(head);
  const fletch = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.12), fletchMat);
  fletch.position.z = -0.08;
  arrow.add(fletch);
  arrow.visible = false;
  bow.add(arrow);
  bow.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group: bow, arrow, string: stringGeo };
}
