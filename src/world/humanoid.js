// Procedural humanoid rig builder. Each character is assembled from primitive
// meshes parented to pivot groups (hips -> spine -> chest -> shoulders ->
// elbows, hips -> thighs -> knees). The pivots are driven by the animation
// code in player.js / boss.js, which gives us cheap, fully-controlled
// animation without external GLB assets.

import * as THREE from 'three';

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, ...opts });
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

  const skinMat = mat(skin, { roughness: 0.62 });
  const clothMat = mat(cloth, { roughness: 0.82, side: THREE.DoubleSide });
  const cloth2Mat = mat(cloth2, { roughness: 0.8 });
  const hairMat = mat(hair, { roughness: 0.5 });
  const goldMat = mat(0xd7a83b, { metalness: 0.9, roughness: 0.28 });
  const bowMat = mat(bowColor, { roughness: 0.55 });
  const stringMat = new THREE.LineBasicMaterial({ color: 0xe8ddc4 });

  // pelvis / hips
  const hips = new THREE.Group();
  hips.position.y = 1.0;
  body.add(hips);

  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.16, 4, 10), cloth2Mat);
  pelvis.rotation.z = Math.PI / 2;
  pelvis.scale.set(1, 1, 0.8);
  hips.add(pelvis);

  // dhoti skirt
  const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.72, 10, 1, true), clothMat);
  skirt.position.y = -0.32;
  skirt.rotation.y = 0.3;
  hips.add(skirt);

  // spine
  const spine = new THREE.Group();
  spine.position.y = 0.05;
  hips.add(spine);
  const belly = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.22, 4, 10), skinMat);
  belly.position.y = 0.22;
  belly.scale.set(1, 1, 0.75);
  spine.add(belly);
  // angavastra / sash
  const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.28, 10, 1, true), cloth2Mat);
  sash.position.y = 0.3;
  sash.rotation.z = 0.1;
  spine.add(sash);

  // chest
  const chest = new THREE.Group();
  chest.position.y = 0.44;
  spine.add(chest);
  const chestMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.26, 4, 10), skinMat);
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
  if (isBoss) {
    // Karna's kavacha (sun armour) plates
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.21, 0.3, 12, 1, true), goldMat);
    plate.position.y = 0.16;
    plate.scale.set(1.05, 1, 0.82);
    chest.add(plate);
    const kundala = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 6, 14), goldMat);
    kundala.position.set(0, 0.45, 0);
    kundala.rotation.x = Math.PI / 2;
    chest.add(kundala);
  }

  // head
  const neck = new THREE.Group();
  neck.position.y = 0.36;
  chest.add(neck);
  const headMesh = new THREE.Group();
  neck.add(headMesh);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 14), skinMat);
  skull.position.y = 0.14;
  skull.scale.set(0.92, 1.05, 0.95);
  headMesh.add(skull);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 6), skinMat);
  nose.position.set(0, 0.12, 0.13);
  nose.rotation.x = Math.PI / 2;
  headMesh.add(nose);
  const hairMesh = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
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
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.24, 4, 8), skinMat);
    upper.position.y = -0.16;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.31;
    shoulder.add(elbow);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.22, 4, 8), skinMat);
    fore.position.y = -0.14;
    elbow.add(fore);
    // bracer
    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.06, 0.1, 8, 1, true), goldMat);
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
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.34, 4, 8), cloth2Mat);
    thigh.position.y = -0.24;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.46;
    hip.add(knee);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.34, 4, 8), skinMat);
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
  arms.R.hand.add(bow);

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

  // shadow casting
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  return {
    root, body, hips, spine, chest, neck, head: headMesh,
    arms, legs, bow, arrow, string: stringGeo, eyes,
    scale,
  };
}
