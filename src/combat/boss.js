// Karna — Radheya, son of Surya — a procedural high-detail boss with a
// golden kavaca, kundala earrings, kirita crown, Vijayа bow and a spoked war
// chariot. Telegraphed attacks resolve against the player's position, dodge
// i-frames and parry window through callbacks owned by the Duel director.

import * as THREE from 'three';
import { clamp, damp, lerp, angleWrap } from '../core/math.js';
import { MeshMerger } from '../core/merge.js';
import { skinTexture, armorTextures } from '../world/textures.js';

const MOVES = {
  spearSweep:   { name: 'Bow Sweep',      tell: 0.8,  recover: 0.65, damage: 12, kind: 'melee',  radius: 7.2, phase: 1 },
  sunArrow:     { name: 'Arrows of Surya', tell: 0.75, recover: 0.7,  damage: 11, kind: 'volley', phase: 1 },
  suryaStrike:  { name: 'Surya Chakra',   tell: 1.15, recover: 0.8,  damage: 17, kind: 'aoe',    radius: 4.2, phase: 1 },
  kavacaBurst:  { name: 'Kavaca Burst',   tell: 1.0,  recover: 0.85, damage: 20, kind: 'aoe',    radius: 8.6, phase: 2 },
  chariotCharge:{ name: 'Chariot Charge', tell: 0.9,  recover: 1.0,  damage: 22, kind: 'charge', phase: 2 },
  vasaviShakti: { name: 'Vasavi Shakti',  tell: 1.7,  recover: 1.25, damage: 46, kind: 'aoe',    radius: 6.5, phase: 3, ultimate: true },
  finalSun:     { name: 'The Setting Sun',tell: 1.3,  recover: 1.1,  damage: 18, kind: 'multi',  radius: 3.6, phase: 3 },
};

const PHASE_POOL = {
  1: ['spearSweep', 'sunArrow', 'suryaStrike', 'sunArrow'],
  2: ['sunArrow', 'suryaStrike', 'kavacaBurst', 'chariotCharge', 'spearSweep'],
  3: ['sunArrow', 'suryaStrike', 'vasaviShakti', 'finalSun', 'kavacaBurst'],
};

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

let _karnaTextures = null;
function karnaTextures() {
  if (_karnaTextures) return _karnaTextures;
  const armor = canvasTex(256, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#f0c45a'); gr.addColorStop(0.5, '#c9973a'); gr.addColorStop(1, '#8a6324');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // scale mail
    g.strokeStyle = 'rgba(70,42,10,0.55)'; g.lineWidth = 2;
    for (let y = 0; y < h + 16; y += 16) {
      for (let x = (y / 16 % 2) * 16; x < w + 16; x += 32) {
        g.beginPath(); g.arc(x, y, 15, 0, Math.PI); g.stroke();
      }
    }
    // filigree bands
    g.strokeStyle = 'rgba(255,236,170,0.8)'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(0, 26); g.lineTo(w, 26); g.stroke();
    g.beginPath(); g.moveTo(0, h - 26); g.lineTo(w, h - 26); g.stroke();
    for (let x = 20; x < w; x += 40) {
      g.fillStyle = 'rgba(90,20,10,0.75)';
      g.beginPath(); g.arc(x, h / 2, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,240,190,0.9)';
      g.beginPath(); g.arc(x, h / 2, 3, 0, Math.PI * 2); g.fill();
    }
  }, [1, 1]);
  const cloth = canvasTex(256, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#7a1414'); gr.addColorStop(0.6, '#5a0f10'); gr.addColorStop(1, '#360808');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e0aa3e'; g.lineWidth = 14; g.strokeRect(7, 7, w - 14, h - 14);
    g.strokeStyle = '#ffd98a'; g.lineWidth = 3; g.strokeRect(24, 24, w - 48, h - 48);
    // sun motif
    g.save(); g.translate(w / 2, h * 0.38);
    g.fillStyle = '#e8b44a'; g.beginPath(); g.arc(0, 0, 34, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ffd98a'; g.lineWidth = 6;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      g.beginPath(); g.moveTo(Math.cos(a) * 44, Math.sin(a) * 44); g.lineTo(Math.cos(a) * 66, Math.sin(a) * 66); g.stroke();
    }
    g.restore();
    // gold dots pattern lower
    g.fillStyle = 'rgba(232,180,74,0.7)';
    for (let y = h * 0.62; y < h - 40; y += 30) for (let x = 40; x < w - 30; x += 30) {
      g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    }
  }, [1, 1]);
  const banner = canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#a86a12'; g.fillRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#d99a24'); gr.addColorStop(1, '#7a4608');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff0b0'; g.beginPath(); g.arc(w / 2, h * 0.32, 26, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#fff0b0'; g.lineWidth = 4;
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 34, h * 0.32 + Math.sin(a) * 34); g.lineTo(w / 2 + Math.cos(a) * 50, h * 0.32 + Math.sin(a) * 50); g.stroke(); }
    g.fillStyle = '#c23a1a'; g.beginPath(); g.arc(w / 2, h * 0.32, 14, 0, Math.PI * 2); g.fill();
  });
  _karnaTextures = { armor, cloth, banner };
  return _karnaTextures;
}

export class Boss {
  constructor(scene, startPos, options = {}) {
    this.scene = scene;
    this.options = options;
    this.fx = options.fx;
    this.audio = options.audio;
    this.pos = startPos.clone();
    this.pos.y = 0;
    this.home = this.pos.clone();
    this.maxHp = 800;
    this.hp = this.maxHp;
    this.phase = 1;
    this.dead = false;
    this.state = 'idle';
    this.stateT = 0;
    this.idleTime = 1.6;
    this.move = null;
    this.moveDef = null;
    this.targetPoint = new THREE.Vector3();
    this._attackTargets = [];
    this._telegraphs = [];
    this._hitDone = false;
    this._chargeDir = new THREE.Vector3();
    this._chargeHit = false;
    this.yaw = 0;
    this.animT = 0;
    this.hitFlash = 0;
    this.aura = 0;
    this.brokenWheel = false;
    this.radius = 2.4;

    this.root = new THREE.Group();
    this.root.position.copy(this.pos);
    this.scene.add(this.root);
    this._buildModel();
    this._animate(0.016);
  }

  // ================================================================ model
  _buildModel() {
    const tex = karnaTextures();
    const skinTex = skinTexture(0x8a5c3a);
    const horseTex = skinTexture(0x9a7658);
    const armTex = armorTextures();
    this.mats = {
      armor: new THREE.MeshStandardMaterial({ map: armTex.map, bumpMap: armTex.bump, bumpScale: 0.85, color: 0xffffff, metalness: 0.85, roughness: 0.34, emissive: 0x3a2200, emissiveIntensity: 0.25, envMapIntensity: 1.2 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xf0b84a, metalness: 0.95, roughness: 0.22, emissive: 0x6b3c00, emissiveIntensity: 0.35, envMapIntensity: 1.4 }),
      goldDim: new THREE.MeshStandardMaterial({ color: 0xa87824, metalness: 0.85, roughness: 0.4 }),
      skin: new THREE.MeshStandardMaterial({ map: skinTex.map, bumpMap: skinTex.bump, bumpScale: 0.55, color: 0xffffff, roughness: 0.56, metalness: 0.02 }),
      skinDark: new THREE.MeshStandardMaterial({ map: skinTex.map, bumpMap: skinTex.bump, bumpScale: 0.55, color: 0xb9aca0, roughness: 0.62, metalness: 0.02 }),
      horse: new THREE.MeshStandardMaterial({ map: horseTex.map, bumpMap: horseTex.bump, bumpScale: 0.7, color: 0xffffff, roughness: 0.7, metalness: 0.02 }),
      cloth: new THREE.MeshStandardMaterial({ map: tex.cloth, color: 0xffffff, roughness: 0.82, side: THREE.DoubleSide }),
      clothDark: new THREE.MeshStandardMaterial({ color: 0x280808, roughness: 0.9, side: THREE.DoubleSide }),
      leather: new THREE.MeshStandardMaterial({ color: 0x2c1a10, roughness: 0.75 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x5a3018, roughness: 0.55, metalness: 0.12 }),
      steel: new THREE.MeshStandardMaterial({ color: 0xcfd6de, metalness: 0.95, roughness: 0.2 }),
      eye: new THREE.MeshBasicMaterial({ color: 0xffe9a8 }),
      jewel: new THREE.MeshStandardMaterial({ color: 0xd42a1e, metalness: 0.4, roughness: 0.15, emissive: 0x7a0e08, emissiveIntensity: 0.8 }),
      banner: new THREE.MeshStandardMaterial({ map: tex.banner, roughness: 0.75, side: THREE.DoubleSide, emissive: 0x3a2200, emissiveIntensity: 0.25 }),
      glow: new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }),
    };

    // ================================================ Chariot (faces +Z)
    const chariot = new THREE.Group();
    this.chariot = chariot;
    this.root.add(chariot);
    const ch = new MeshMerger();
    // platform + gold inlay edges
    ch.add(this.mats.wood, new THREE.BoxGeometry(2.1, 0.18, 1.5), 0, 0.95, 0);
    ch.add(this.mats.gold, new THREE.BoxGeometry(2.2, 0.1, 0.16), 0, 1.07, 0.72);
    ch.add(this.mats.gold, new THREE.BoxGeometry(2.2, 0.1, 0.16), 0, 1.07, -0.72);
    ch.add(this.mats.goldDim, new THREE.BoxGeometry(2.14, 0.035, 0.07), 0, 0.98, 0.755);
    ch.add(this.mats.goldDim, new THREE.BoxGeometry(2.14, 0.035, 0.07), 0, 0.98, -0.755);
    for (const sx of [-1, 1]) {
      ch.add(this.mats.wood, new THREE.BoxGeometry(0.08, 0.62, 1.4), sx * 1.02, 1.35, -0.02);
      ch.add(this.mats.gold, new THREE.BoxGeometry(0.12, 0.1, 1.5), sx * 1.02, 1.68, -0.02);
      ch.add(this.mats.wood, new THREE.BoxGeometry(0.08, 0.85, 0.9), sx * 0.86, 1.5, 0.65, -0.35, 0, 0);
      ch.add(this.mats.gold, new THREE.BoxGeometry(0.12, 0.1, 0.95), sx * 0.86, 1.9, 0.72, -0.35, 0, 0);
      // round shield stowed on the side rail
      ch.add(this.mats.goldDim, new THREE.CylinderGeometry(0.3, 0.3, 0.05, 24), sx * 1.07, 1.36, -0.15, 0, 0, Math.PI / 2);
      ch.add(this.mats.gold, new THREE.SphereGeometry(0.09, 14, 10), sx * 1.11, 1.36, -0.15, 0, 0, 0, 1, 1.4, 1.4);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ch.add(this.mats.gold, new THREE.ConeGeometry(0.035, 0.13, 6), sx * 1.075, 1.36 + Math.cos(a) * 0.24, -0.15 + Math.sin(a) * 0.24, 0, 0, -sx * Math.PI / 2);
      }
    }
    ch.add(this.mats.wood, new THREE.BoxGeometry(1.8, 0.62, 0.08), 0, 1.34, 0.74);
    ch.add(this.mats.gold, new THREE.CylinderGeometry(0.9, 0.9, 0.1, 24, 1, false, -Math.PI / 2, Math.PI), 0, 1.62, 0.74, Math.PI / 2, 0, Math.PI);
    // axle
    ch.add(this.mats.wood, new THREE.CylinderGeometry(0.07, 0.07, 2.4, 10), 0, 0.82, 0, 0, 0, Math.PI / 2);
    // pole / yoke shaft
    ch.add(this.mats.wood, new THREE.CylinderGeometry(0.055, 0.075, 3.6, 10), 0, 1.0, 2.4, Math.PI / 2 - 0.08, 0, 0);
    ch.add(this.mats.gold, new THREE.SphereGeometry(0.12, 12, 10), 0, 1.14, 4.2);
    // yoke strut + crossbar over the horses
    ch.add(this.mats.gold, new THREE.CylinderGeometry(0.045, 0.05, 0.92, 10), 0, 1.6, 4.15);
    ch.add(this.mats.gold, new THREE.CylinderGeometry(0.055, 0.055, 2.3, 12), 0, 2.04, 4.15, 0, 0, Math.PI / 2);
    for (const sx of [-1, 1]) {
      ch.add(this.mats.gold, new THREE.SphereGeometry(0.09, 12, 10), sx * 1.15, 2.04, 4.15);
      ch.add(this.mats.goldDim, new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8), sx * 0.95, 1.82, 4.15, 0, 0, 0);
    }
    // tall banner pole (rear-left)
    ch.add(this.mats.wood, new THREE.CylinderGeometry(0.04, 0.055, 4.6, 8), -0.98, 3.3, -0.72);
    ch.add(this.mats.gold, new THREE.SphereGeometry(0.1, 10, 8), -0.98, 5.62, -0.72);
    ch.add(this.mats.gold, new THREE.ConeGeometry(0.08, 0.4, 8), -0.98, 5.9, -0.72);
    ch.build(chariot, { castShadow: true, receiveShadow: true, name: 'chariot-chassis' });

    // wheels (each rotates)
    this.wheels = [];
    const wheelRim = new THREE.TorusGeometry(0.78, 0.06, 10, 36);
    const rimBand = new THREE.CylinderGeometry(0.84, 0.84, 0.09, 36, 1, true);
    const hubGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.2, 14);
    const capGeo = new THREE.SphereGeometry(0.1, 12, 10);
    const spokeGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.74, 6);
    for (const sx of [-1, 1]) for (const sz of [-0.52, 0.52]) {
      const w = new THREE.Group();
      w.position.set(sx * 1.16, 0.82, sz);
      w.rotation.z = Math.PI / 2;
      const wb = new MeshMerger();
      wb.add(this.mats.goldDim, wheelRim, 0, 0, 0);
      wb.add(this.mats.gold, rimBand, 0, 0, 0, Math.PI / 2, 0, 0);
      wb.add(this.mats.gold, hubGeo, 0, 0, 0);
      wb.add(this.mats.gold, capGeo, 0, 0, 0.12, 0, 0, 0, 1, 1, 0.6);
      wb.add(this.mats.gold, capGeo, 0, 0, -0.12, 0, 0, 0, 1, 1, 0.6);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        wb.add(this.mats.wood, spokeGeo, Math.cos(a) * 0.38, 0, Math.sin(a) * 0.38, 0, -a, Math.PI / 2);
      }
      wb.build(w, { castShadow: true, receiveShadow: true, name: 'chariot-wheel' });
      chariot.add(w);
      this.wheels.push(w);
    }

    // banner flag (CPU flutter on 9x9 grid)
    const flagGeo = new THREE.PlaneGeometry(1.25, 1.9, 8, 8);
    flagGeo.translate(0.63, -0.95, 0);
    const fp = flagGeo.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const fx = fp.getX(i);
      fp.setZ(i, Math.sin(fx * 3.6) * 0.16 * (fx / 1.25));
    }
    flagGeo.computeVertexNormals();
    this.flag = new THREE.Mesh(flagGeo, this.mats.banner);
    this.flag.position.set(-0.96, 5.5, -0.72);
    this.flag.userData.base = flagGeo.attributes.position.array.slice();
    chariot.add(this.flag);

    // ---- Two bay war horses, fly gallop with instanced legs
    const horseRig = new THREE.Group();
    horseRig.name = 'horse-rig';
    this.horseRig = horseRig;
    chariot.add(horseRig);
    const hb = new MeshMerger();
    this._horses = [];
    this._legBases = [];
    for (const sx of [-1, 1]) {
      const bx = sx * 0.82, bz = 3.45;
      this._horses.push({ x: bx, z: bz, phase: sx > 0 ? 0 : 1.7 });
      // barrel + chest + rump
      hb.add(this.mats.horse, new THREE.CapsuleGeometry(0.42, 1.15, 10, 20), bx, 1.62, bz, Math.PI / 2, 0, 0);
      hb.add(this.mats.horse, new THREE.SphereGeometry(0.45, 22, 16), bx, 1.66, bz + 0.62, 0, 0, 0, 0.95, 1.0, 1.05);
      hb.add(this.mats.horse, new THREE.SphereGeometry(0.43, 22, 16), bx, 1.62, bz - 0.62, 0, 0, 0, 1, 1, 1.05);
      // neck + head + muzzle
      hb.add(this.mats.horse, new THREE.CapsuleGeometry(0.23, 0.62, 8, 16), bx, 2.2, bz + 0.92, 0.588, 0, 0);
      hb.add(this.mats.horse, new THREE.CapsuleGeometry(0.17, 0.42, 8, 14), bx, 2.42, bz + 1.42, 2.356, 0, 0, 0.85, 1, 1.15);
      hb.add(this.mats.horse, new THREE.SphereGeometry(0.135, 16, 12), bx, 2.25, bz + 1.6, 0, 0, 0, 0.9, 0.9, 1.1);
      // ears
      hb.add(this.mats.horse, new THREE.ConeGeometry(0.05, 0.17, 8), bx - 0.1, 2.82, bz + 1.18, -0.2, 0, 0.15);
      hb.add(this.mats.horse, new THREE.ConeGeometry(0.05, 0.17, 8), bx + 0.1, 2.82, bz + 1.18, -0.2, 0, -0.15);
      // mane / forelock
      for (let i = 0; i < 5; i++) {
        hb.add(this.mats.clothDark, new THREE.BoxGeometry(0.09, 0.2, 0.26), bx, 2.62 - i * 0.105, bz + 1.24 - i * 0.13, 0.5, 0, 0);
      }
      hb.add(this.mats.clothDark, new THREE.SphereGeometry(0.1, 10, 8), bx, 2.72, bz + 1.33, 0, 0, 0, 0.6, 0.8, 0.5);
      // tail
      hb.add(this.mats.clothDark, new THREE.CapsuleGeometry(0.085, 0.7, 6, 12), bx, 1.3, bz - 0.96, -0.46, 0, 0);
      hb.add(this.mats.clothDark, new THREE.SphereGeometry(0.13, 12, 10), bx, 0.86, bz - 0.78, 0, 0, 0, 0.8, 1.3, 0.8);
      // red caparison with gold trim
      hb.add(this.mats.cloth, new THREE.BoxGeometry(0.92, 0.07, 0.78), bx, 2.035, bz - 0.04);
      hb.add(this.mats.gold, new THREE.BoxGeometry(0.96, 0.05, 0.08), bx, 2.03, bz - 0.44);
      hb.add(this.mats.gold, new THREE.BoxGeometry(0.96, 0.05, 0.08), bx, 2.03, bz + 0.36);
      hb.add(this.mats.cloth, new THREE.BoxGeometry(0.07, 0.46, 0.62), bx + sx * 0.47, 1.78, bz - 0.04);
      // gold neck collars
      hb.add(this.mats.gold, new THREE.TorusGeometry(0.29, 0.045, 10, 22), bx, 2.12, bz + 0.82, -0.983, 0, 0);
      hb.add(this.mats.gold, new THREE.TorusGeometry(0.25, 0.04, 10, 22), bx, 2.38, bz + 1.03, -0.983, 0, 0);
      for (let l = 0; l < 4; l++) {
        this._legBases.push([bx + (l % 2 ? 0.2 : -0.2), 1.38, bz + (l < 2 ? 0.62 : -0.62)]);
      }
    }
    hb.build(horseRig, { castShadow: true, receiveShadow: true, name: 'horses' });

    // instanced gallop legs (8 = 2 horses x 4), one draw call
    const legBag = new MeshMerger();
    legBag.add(this.mats.horse, new THREE.CapsuleGeometry(0.115, 0.55, 6, 12), 0, -0.42, 0);
    legBag.add(this.mats.horse, new THREE.CapsuleGeometry(0.08, 0.45, 6, 12), 0, -0.92, 0);
    legBag.add(this.mats.leather, new THREE.CylinderGeometry(0.1, 0.095, 0.17, 10), 0, -1.2, 0);
    const legTmp = new THREE.Group();
    legBag.build(legTmp);
    // two material bags -> split by material: coat geometry + hoof geometry
    const coatMesh = legTmp.children.find((m) => m.material === this.mats.horse);
    const hoofMesh = legTmp.children.find((m) => m.material === this.mats.leather);
    this.horseLegs = new THREE.InstancedMesh(coatMesh.geometry, this.mats.horse, 8);
    this.horseLegs.castShadow = true; this.horseLegs.receiveShadow = true; this.horseLegs.frustumCulled = false;
    horseRig.add(this.horseLegs);
    this.horseHooves = new THREE.InstancedMesh(hoofMesh.geometry, this.mats.leather, 8);
    this.horseHooves.castShadow = true; this.horseHooves.frustumCulled = false;
    horseRig.add(this.horseHooves);
    legTmp.remove(coatMesh, hoofMesh);
    const dm = new THREE.Object3D();
    for (let i = 0; i < 8; i++) {
      const b = this._legBases[i];
      dm.position.set(b[0], b[1], b[2]);
      dm.updateMatrix();
      this.horseLegs.setMatrixAt(i, dm.matrix);
      this.horseHooves.setMatrixAt(i, dm.matrix);
    }
    this.horseLegs.instanceMatrix.needsUpdate = true;
    this.horseHooves.instanceMatrix.needsUpdate = true;

    // ================================================ Karna body
    const body = new THREE.Group();
    this.body = body;
    this.bodyBaseY = 1.04;
    body.position.z = -0.05;
    this.root.add(body);

    // legs
    const lb = new MeshMerger();
    for (const sx of [-1, 1]) {
      lb.add(this.mats.cloth, new THREE.CapsuleGeometry(0.14, 0.36, 8, 14), sx * 0.16, 0.62, 0, 0.04, 0, 0);
      lb.add(this.mats.gold, new THREE.CapsuleGeometry(0.1, 0.36, 8, 14), sx * 0.17, 0.2, 0.02);
      lb.add(this.mats.leather, new THREE.BoxGeometry(0.16, 0.1, 0.32), sx * 0.17, 0.02, 0.08);
      lb.add(this.mats.gold, new THREE.TorusGeometry(0.11, 0.028, 8, 16), sx * 0.165, 0.42, 0.01, Math.PI / 2, 0, 0);
      lb.add(this.mats.goldDim, new THREE.TorusGeometry(0.105, 0.02, 8, 16), sx * 0.17, 0.075, 0.045, Math.PI / 2, 0, 0);
    }
    lb.build(body, { castShadow: true, receiveShadow: true, name: 'karna-legs' });

    // dhoti skirt
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.52, 0.72, 24, 4, true), this.mats.cloth);
    skirt.position.set(0, 0.62, 0);
    skirt.castShadow = true; skirt.receiveShadow = true;
    body.add(skirt);
    this.skirt = skirt;

    // hip belt + pendant
    const belt = new MeshMerger();
    belt.add(this.mats.gold, new THREE.TorusGeometry(0.3, 0.055, 10, 28), 0, 0.92, 0, Math.PI / 2, 0, 0);
    belt.add(this.mats.gold, new THREE.TorusGeometry(0.305, 0.02, 8, 28), 0, 0.86, 0, Math.PI / 2, 0, 0);
    belt.add(this.mats.gold, new THREE.OctahedronGeometry(0.1, 0), 0, 0.78, 0.31, 0, 0, 0, 0.8, 1.1, 0.5);
    belt.build(body, { castShadow: true, receiveShadow: true, name: 'karna-belt' });
    const pendant = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), this.mats.jewel);
    pendant.position.set(0, 0.78, 0.33);
    body.add(pendant);

    // torso
    const torso = new THREE.Group();
    this.torso = torso;
    torso.position.y = 1.0;
    body.add(torso);
    const tb = new MeshMerger();
    tb.add(this.mats.armor, new THREE.CylinderGeometry(0.25, 0.28, 0.34, 20, 3), 0, 0.15, 0);
    tb.add(this.mats.armor, new THREE.SphereGeometry(0.36, 24, 18), 0, 0.5, 0, 0, 0, 0, 1.08, 0.95, 0.74);
    for (const sx of [-1, 1]) {
      tb.add(this.mats.gold, new THREE.SphereGeometry(0.2, 18, 14), sx * 0.17, 0.54, 0.17, 0, 0, 0, 1.0, 0.8, 0.45);
    }
    // sun emblem disc + rays
    tb.add(this.mats.gold, new THREE.CylinderGeometry(0.105, 0.105, 0.04, 22), 0, 0.57, 0.28, Math.PI / 2, 0, 0);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      tb.add(this.mats.gold, new THREE.ConeGeometry(0.02, 0.09, 6), Math.cos(a) * 0.135, 0.57 + Math.sin(a) * 0.135, 0.285, 0, 0, a - Math.PI / 2);
    }
    tb.add(this.mats.gold, new THREE.TorusGeometry(0.2, 0.05, 10, 24), 0, 0.78, 0, Math.PI / 2, 0, 0);
    // layered pauldrons
    for (const sx of [-1, 1]) {
      const px = sx * 0.42, py = 0.68;
      tb.add(this.mats.armor, new THREE.SphereGeometry(0.24, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), px, py, 0, 0, 0, 0, 1.15, 0.9, 1.05);
      tb.add(this.mats.gold, new THREE.TorusGeometry(0.25, 0.035, 8, 24), px, py - 0.05, 0, Math.PI / 2, 0, 0);
      tb.add(this.mats.gold, new THREE.ConeGeometry(0.06, 0.22, 8), px + sx * 0.16, py + 0.12, 0, 0, 0, -sx * 0.9);
      tb.add(this.mats.armor, new THREE.TorusGeometry(0.22, 0.05, 8, 22, Math.PI), px, py - 0.12, 0, Math.PI / 2, 0, 0);
    }
    tb.build(torso, { castShadow: true, receiveShadow: true, name: 'karna-torso' });
    this.emblemMat = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffa63a, emissiveIntensity: 1.2, metalness: 0.4, roughness: 0.3 });
    const emblemCore = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 18), this.emblemMat);
    emblemCore.rotation.x = Math.PI / 2; emblemCore.position.set(0, 0.57, 0.3);
    torso.add(emblemCore);
    this.emblemMesh = emblemCore;

    // arms: shoulder -> elbow -> hand groups (each group is merged per material)
    const mkArm = (sx) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(sx * 0.45, 0.58, 0);
      torso.add(shoulder);
      const sb = new MeshMerger();
      sb.add(this.mats.skin, new THREE.CapsuleGeometry(0.105, 0.24, 8, 14), 0, -0.2, 0);
      sb.add(this.mats.gold, new THREE.SphereGeometry(0.115, 14, 10), 0, 0, 0);
      sb.add(this.mats.gold, new THREE.TorusGeometry(0.11, 0.03, 8, 18), 0, -0.26, 0, Math.PI / 2, 0, 0);
      sb.build(shoulder, { castShadow: true, receiveShadow: true, name: 'karna-upperarm' });

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.4, 0);
      shoulder.add(elbow);
      const eb = new MeshMerger();
      eb.add(this.mats.skin, new THREE.CapsuleGeometry(0.085, 0.24, 8, 14), 0, -0.16, 0);
      eb.add(this.mats.gold, new THREE.CylinderGeometry(0.092, 0.11, 0.24, 16), 0, -0.2, 0);
      eb.add(this.mats.goldDim, new THREE.TorusGeometry(0.1, 0.022, 8, 18), 0, -0.09, 0, Math.PI / 2, 0, 0);
      eb.build(elbow, { castShadow: true, receiveShadow: true, name: 'karna-forearm' });

      const hand = new THREE.Group();
      hand.position.set(0, -0.34, 0);
      elbow.add(hand);
      const hnd = new MeshMerger();
      hnd.add(this.mats.skinDark, new THREE.SphereGeometry(0.085, 14, 10), 0, -0.02, 0, 0, 0, 0, 0.82, 1.1, 0.9);
      for (let i = 0; i < 4; i++) {
        hnd.add(this.mats.skinDark, new THREE.CapsuleGeometry(0.02, 0.07, 4, 8), (i - 1.5) * 0.032, -0.075, 0.055, 0.7, 0, 0);
      }
      hnd.add(this.mats.skinDark, new THREE.CapsuleGeometry(0.022, 0.055, 4, 8), -sx * 0.075, -0.02, 0.03, 0.4, 0, sx * 0.5);
      hnd.build(hand, { castShadow: false, receiveShadow: true, name: 'karna-hand' });
      return { shoulder, elbow, hand };
    };
    this.armL = mkArm(-1);
    this.armR = mkArm(1);

    // head + kirita crown
    const head = new THREE.Group();
    this.head = head;
    head.position.y = 0.92;
    torso.add(head);
    const hd = new MeshMerger();
    hd.add(this.mats.skinDark, new THREE.CylinderGeometry(0.1, 0.12, 0.14, 14), 0, 0.0, 0);
    hd.add(this.mats.skin, new THREE.SphereGeometry(0.185, 24, 20), 0, 0.19, 0, 0, 0, 0, 0.92, 1.12, 0.98);
    hd.add(this.mats.skin, new THREE.SphereGeometry(0.14, 18, 14), 0, 0.11, 0.035, 0, 0, 0, 0.9, 0.95, 0.95);
    hd.add(this.mats.skin, new THREE.ConeGeometry(0.026, 0.085, 8), 0, 0.16, 0.19, 0.2, 0, 0);
    hd.add(this.mats.clothDark, new THREE.ConeGeometry(0.1, 0.2, 10), 0, 0.02, 0.11, 0.35, 0, 0);
    hd.add(this.mats.clothDark, new THREE.CapsuleGeometry(0.018, 0.08, 4, 8), -0.05, 0.105, 0.165, 0.2, 0, 1.2);
    hd.add(this.mats.clothDark, new THREE.CapsuleGeometry(0.018, 0.08, 4, 8), 0.05, 0.105, 0.165, 0.2, 0, -1.2);
    for (const sx of [-1, 1]) {
      hd.add(this.mats.clothDark, new THREE.BoxGeometry(0.08, 0.022, 0.03), sx * 0.07, 0.245, 0.165, 0, 0, sx * 0.22);
      hd.add(this.mats.gold, new THREE.TorusGeometry(0.055, 0.02, 8, 18), sx * 0.19, 0.1, 0.02, 0, Math.PI / 2, 0);
      hd.add(this.mats.gold, new THREE.SphereGeometry(0.032, 10, 8), sx * 0.185, 0.03, 0.02);
    }
    // hair
    hd.add(this.mats.clothDark, new THREE.SphereGeometry(0.19, 16, 14), 0, 0.2, -0.07, 0, 0, 0, 0.95, 1.05, 0.95);
    // crown: band, tier, finial, 9 points, disc
    hd.add(this.mats.gold, new THREE.CylinderGeometry(0.175, 0.185, 0.13, 24), 0, 0.31, 0);
    hd.add(this.mats.armor, new THREE.CylinderGeometry(0.1, 0.17, 0.2, 24), 0, 0.47, 0);
    hd.add(this.mats.gold, new THREE.ConeGeometry(0.075, 0.24, 16), 0, 0.69, 0);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      hd.add(this.mats.gold, new THREE.ConeGeometry(0.035, 0.16, 6), Math.cos(a) * 0.17, 0.43, Math.sin(a) * 0.17);
    }
    hd.add(this.mats.gold, new THREE.TorusGeometry(0.09, 0.022, 8, 20), 0, 0.51, 0, Math.PI / 2, 0, 0);
    const headShadow = new Set([this.mats.skin, this.mats.skinDark, this.mats.clothDark, this.mats.gold, this.mats.armor]);
    hd.build(head, { castShadow: true, receiveShadow: true, name: 'karna-head', shadowMats: headShadow });

    const eyes = new MeshMerger();
    for (const sx of [-1, 1]) eyes.add(this.mats.eye, new THREE.SphereGeometry(0.032, 10, 8), sx * 0.066, 0.2, 0.16);
    eyes.build(head, { name: 'karna-eyes' });
    const kundala = new MeshMerger();
    for (const sx of [-1, 1]) kundala.add(this.mats.glow, new THREE.CircleGeometry(0.04, 14), sx * 0.195, 0.1, 0.02, 0, sx * Math.PI / 2, 0);
    kundala.build(head, { name: 'karna-kundala' });
    const browJewel = new MeshMerger();
    browJewel.add(this.mats.jewel, new THREE.OctahedronGeometry(0.04, 0), 0, 0.42, 0.175);
    browJewel.build(head, { name: 'karna-jewel' });

    // ---- Vijaya bow in left hand
    const bow = new THREE.Group();
    this.bow = bow;
    this.armL.hand.add(bow);
    bow.position.set(0, -0.04, 0.02);
    bow.rotation.set(Math.PI / 2, 0, 0);
    const bowGroup = new THREE.Group();
    bow.add(bowGroup);
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = (i / 12) * 2 - 1;
      pts.push(new THREE.Vector3(0, t * 0.72, 0.13 * (1 - t * t) - 0.05 + 0.06 * Math.pow(Math.abs(t), 3)));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const bb = new MeshMerger();
    bb.add(this.mats.gold, new THREE.TubeGeometry(curve, 30, 0.028, 8, false));
    bb.add(this.mats.leather, new THREE.CylinderGeometry(0.04, 0.04, 0.22, 12));
    bb.build(bowGroup, { name: 'vijaya', castShadow: false, receiveShadow: false });
    const sgeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.72, 0.0), new THREE.Vector3(0, 0.72, 0.0)]);
    this.bowString = new THREE.Line(sgeo, new THREE.LineBasicMaterial({ color: 0xfff0cc, transparent: true, opacity: 0.85 }));
    bowGroup.add(this.bowString);

    // ---- aura light (phase 2+)
    this.auraLight = new THREE.PointLight(0xffb04a, 0, 12, 2);
    this.auraLight.position.set(0, 2.4, 0.4);
    this.root.add(this.auraLight);

    // visible in the planar reflection (wet ground, puddles)
    if (this.options.gfx) this.options.gfx.markMirror(this.root);
  }

  // ================================================================ helpers
  _event(type, data) { this.options.onEvent?.(type, data); }

  _clearTelegraphs() {
    for (const tg of this._telegraphs) tg.finish?.();
    this._telegraphs = [];
  }

  _startMove(moveName) {
    this.move = moveName;
    this.moveDef = MOVES[moveName];
    this.state = 'tell';
    this.stateT = 0;
    this._hitDone = false;
    this._chargeHit = false;
    this._clearTelegraphs();
    const def = this.moveDef;

    switch (def.kind) {
      case 'melee':
        this._telegraphs.push(this.fx?.groundTelegraph(this.pos, def.radius, 0xff8a3a, def.tell));
        break;
      case 'aoe':
        this.targetPoint.set(this._player.pos.x, 0, this._player.pos.z);
        this._telegraphs.push(this.fx?.groundTelegraph(this.targetPoint, def.radius, def.ultimate ? 0xffe08a : 0xff6a2a, def.tell));
        if (def.ultimate) {
          // secondary inner countdown ring
          this._telegraphs.push(this.fx?.groundTelegraph(this.targetPoint, def.radius * 0.55, 0xffffff, def.tell));
        }
        break;
      case 'multi':
        this._attackTargets = [];
        for (let i = 0; i < 3; i++) {
          const a = this._player.pos.clone();
          const ang = Math.random() * Math.PI * 2 + i * 2.1;
          if (i > 0) { a.x += Math.cos(ang) * 4.2; a.z += Math.sin(ang) * 4.2; }
          a.y = 0;
          this._attackTargets.push(a);
          this._telegraphs.push(this.fx?.groundTelegraph(a, def.radius, 0xffa64a, def.tell));
        }
        break;
      case 'charge':
        this._chargeDir.set(this._player.pos.x - this.pos.x, 0, this._player.pos.z - this.pos.z);
        if (this._chargeDir.lengthSq() < 0.01) this._chargeDir.set(0, 0, 1);
        this._chargeDir.normalize();
        // telegraph a line of rings along the dash
        for (let i = 1; i <= 5; i++) {
          const p = this.pos.clone().addScaledVector(this._chargeDir, i * 3.0);
          this._telegraphs.push(this.fx?.groundTelegraph(p, 2.4, 0xff7a2a, def.tell));
        }
        break;
      default:
        break;
    }
    this._event('bossTell', { move: moveName });
    if (def.kind === 'volley' || def.kind === 'aoe' || def.kind === 'multi') {
      // gather light at the bow / hand
      if (this.fx) {
        this.fx.sparkBurst(new THREE.Vector3(this.pos.x, 3.0, this.pos.z + 0.5), { count: 14, color: 0xffc45a, speed: 4, size: 0.45, life: 0.6, gravity: -1 });
      }
    }
  }

  _resolveStrike() {
    const def = this.moveDef;
    if (!def || this._hitDone) return;
    this._hitDone = true;
    const player = this._player;
    const fx = this.fx;

    const tryHit = (radius, center = null, damage = def.damage) => {
      const c = center || this.pos;
      const d = Math.hypot(player.pos.x - c.x, player.pos.z - c.z);
      if (d > radius) return false;
      if (player.parryTimer > 0) {
        this._event('parrySuccess', { move: this.move, perfect: player.parryAge < 0.17, point: c.clone() });
        if (fx) { fx.sparkBurst(new THREE.Vector3(player.pos.x, 1.4, player.pos.z), { count: 30, color: 0xffe6a8, speed: 9, size: 0.55, life: 0.5 }); }
        return true;
      }
      if (player.invulnerable > 0) {
        this._event('dodged', { move: this.move });
        return true;
      }
      this.options.onHitPlayer?.({ move: this.move, name: def.name, damage, kind: def.kind });
      return true;
    };

    switch (this.move) {
      case 'spearSweep': {
        if (fx) {
          fx.pulseRing(this.pos, def.radius, 0xffb060, 0.5);
          fx.sparkBurst(new THREE.Vector3(this.pos.x, 2.0, this.pos.z + 1.4), { count: 36, color: 0xffc070, speed: 10, size: 0.5, life: 0.5 });
          fx.shake(0.25);
        }
        tryHit(def.radius);
        break;
      }
      case 'sunArrow': {
        const origin = new THREE.Vector3(this.pos.x, 3.1, this.pos.z).addScaledVector(this._forwardTo(player.pos), 0.6);
        const target = player.pos.clone(); target.y = 1.35;
        for (let i = -1; i <= 1; i++) {
          const dir = target.clone().sub(origin).normalize();
          // spread fan
          dir.x += i * 0.055; dir.y += (i === 0 ? 0.02 : 0); dir.z += 0;
          dir.normalize();
          this.options.onFireArrow?.({ origin: origin.clone(), dir, speed: 24 + i * 0.5, power: 0.75, damage: def.damage, fromBoss: true, bossArrow: true });
        }
        if (fx) {
          fx.sparkBurst(origin, { count: 20, color: 0xffcf6a, speed: 7, size: 0.5, life: 0.5 });
          fx.flash(0xffb050, 0.08);
        }
        this._event('bossStrike', { move: this.move });
        break;
      }
      case 'suryaStrike': {
        const c = this.targetPoint.clone();
        const astra = { color: 0xff8a2a, color2: 0xffe6a0, radius: def.radius };
        fx?.astraBurst(new THREE.Vector3(c.x, 1.2, c.z), astra, { scale: 1.0, groundY: 0.06 });
        // pillar of sunfire from the sky
        if (fx) {
          fx.beam(new THREE.Vector3(c.x, 26, c.z), new THREE.Vector3(c.x, 0.2, c.z), 0xffd27a, 1.0);
          fx.dustBurst(c, { count: 22, color: 0x8f6a4a, speed: 8, size: 2.6, life: 1.6, spread: 2 });
        }
        tryHit(def.radius, c);
        break;
      }
      case 'kavacaBurst': {
        const center = this.pos.clone();
        const astra = { color: 0xffb52a, color2: 0xfff0b0, radius: def.radius };
        fx?.astraBurst(new THREE.Vector3(center.x, 1.4, center.z), astra, { scale: 1.35, groundY: 0.06, mandala: true });
        fx?.pulseRing(center, def.radius, 0xffd27a, 0.55);
        tryHit(def.radius, center);
        break;
      }
      case 'chariotCharge': {
        this.state = 'strike';
        this.stateT = 0;
        return;
      }
      case 'vasaviShakti': {
        const c = this.targetPoint.clone();
        const astra = { color: 0xffcf6a, color2: 0xffffff, radius: def.radius };
        fx?.astraBurst(new THREE.Vector3(c.x, 1.4, c.z), astra, { scale: 1.95, groundY: 0.06, mandala: true });
        if (fx) {
          fx.beam(new THREE.Vector3(c.x, 34, c.z), new THREE.Vector3(c.x, 0.2, c.z), 0xfff0c0, 1.6);
          fx.sparkBurst(new THREE.Vector3(c.x, 1.5, c.z), { count: 90, color: 0xffe0a0, speed: 18, size: 0.8, life: 1.2 });
          fx.slowMoPulse(0.5, 0.35);
        }
        tryHit(def.radius, c);
        break;
      }
      case 'finalSun': {
        for (const c of this._attackTargets) {
          fx?.astraBurst(new THREE.Vector3(c.x, 1.2, c.z), { color: 0xff7a2a, color2: 0xffe0a0, radius: def.radius }, { scale: 0.85, groundY: 0.06 });
          fx?.beam(new THREE.Vector3(c.x, 24, c.z), new THREE.Vector3(c.x, 0.2, c.z), 0xffcf7a, 0.7);
          tryHit(def.radius, c);
        }
        break;
      }
    }
    this._event('bossStrike', { move: this.move });
  }

  _forwardTo(target) {
    const v = new THREE.Vector3(target.x - this.pos.x, 0, target.z - this.pos.z);
    if (v.lengthSq() < 0.0001) v.set(0, 0, 1);
    return v.normalize();
  }

  // ================================================================ damage
  takeDamage(amount, opts = {}) {
    if (this.dead) return;
    let dmg = amount;
    if (this.phase >= 2) dmg *= 0.9;
    this.hp = Math.max(0, this.hp - dmg);
    this.hitFlash = 1;
    if (opts.heavy) this.animT = 0;

    const pct = this.hp / this.maxHp;
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      this.state = 'dead';
      this.stateT = 0;
      this._clearTelegraphs();
      this._event('bossDead', {});
      return;
    }
    if (this.phase === 1 && pct <= 0.66) {
      this.phase = 2;
      this._event('phase2', {});
      this._enterPhase();
    } else if (this.phase === 2 && pct <= 0.33) {
      this.phase = 3;
      this._event('phase3', {});
      this._enterPhase();
    }
  }

  _enterPhase() {
    this._clearTelegraphs();
    this.state = 'recover';
    this.stateT = 0;
    this.move = null;
    this.moveDef = null;
    this.idleTime = 0.9;
    const fx = this.fx;
    if (fx) {
      const astra = this.phase === 2 ? { color: 0xffb52a, color2: 0xfff0c0, radius: 9 } : { color: 0xff5a1a, color2: 0xffd27a, radius: 11 };
      fx.astraBurst(new THREE.Vector3(this.pos.x, 1.5, this.pos.z), astra, { scale: 1.4, groundY: 0.06, mandala: true });
      fx.shake(0.6);
    }
    if (this.phase === 3) {
      // chariot is shattered — Karna fights on foot, Radheya at the wheel
      this.brokenWheel = true;
      this.bodyBaseY = 0.0;
      this.chariot.visible = false;
      if (fx) {
        fx.dustBurst(this.pos, { count: 34, color: 0x9a7a5a, speed: 6, size: 3.0, life: 2.0, spread: 3 });
        fx.sparkBurst(new THREE.Vector3(this.pos.x, 1.0, this.pos.z), { count: 60, color: 0xffa040, speed: 10, size: 0.6, life: 1.0 });
      }
    }
  }

  // ================================================================ update
  update(dt, player) {
    this._player = player;
    this.animT += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 3.5);
    this.stateT += dt;

    // face the player
    const dx = player.pos.x - this.pos.x, dz = player.pos.z - this.pos.z;
    const wantYaw = Math.atan2(dx, dz);
    this.yaw += angleWrap(wantYaw - this.yaw) * Math.min(1, dt * 4.5);
    this.root.rotation.y = this.yaw;

    if (this.dead) {
      this._updateDeath(dt);
      this.root.position.copy(this.pos);
      return;
    }

    // phases & aura
    const wantAura = this.phase === 1 ? 0 : this.phase === 2 ? 0.45 : 0.9;
    this.aura = damp(this.aura, wantAura, 3, dt);
    this.auraLight.intensity = this.aura * (22 + Math.sin(this.animT * 5) * 5);
    this.mats.gold.emissiveIntensity = 0.35 + this.aura * 1.5 + this.hitFlash * 1.5;
    this.mats.armor.emissiveIntensity = 0.25 + this.aura * 0.9 + this.hitFlash * 2.2;
    this.mats.glow.opacity = (this.phase >= 2 ? 0.85 : 0.25) + Math.sin(this.animT * 6) * 0.1;
    this.emblemMat.emissiveIntensity = 1.2 + this.aura * 3 + Math.sin(this.animT * 4) * 0.3;

    // AI state machine
    switch (this.state) {
      case 'idle': {
        if (this.stateT >= this.idleTime) {
          const pool = PHASE_POOL[this.phase];
          let pick = pool[(Math.random() * pool.length) | 0];
          // avoid chariot charge if too close, avoid repeating aoe twice
          if (pick === 'chariotCharge' && Math.hypot(dx, dz) < 7) pick = 'sunArrow';
          if (pick === this.move) pick = pool[(pool.indexOf(pick) + 1) % pool.length];
          this._startMove(pick);
        }
        break;
      }
      case 'tell': {
        const def = this.moveDef;
        if (this.stateT >= def.tell) {
          this.state = 'strike';
          this.stateT = 0;
          if (def.kind !== 'charge') {
            this._resolveStrike();
            this._clearTelegraphs();
          }
        }
        break;
      }
      case 'strike': {
        if (this.move === 'chariotCharge') {
          this._updateCharge(dt);
          if (this.stateT > 0.55 || this._chargeDist <= 0) {
            this._clearTelegraphs();
            this.state = 'recover';
            this.stateT = 0;
          }
        } else if (this.stateT > 0.3) {
          this.state = 'recover';
          this.stateT = 0;
        }
        break;
      }
      case 'recover': {
        if (this.stateT >= (this.moveDef?.recover ?? 0.8)) {
          this.state = 'idle';
          this.stateT = 0;
          this.move = null;
          this.moveDef = null;
          this.idleTime = (this.phase === 1 ? 1.5 : this.phase === 2 ? 1.15 : 0.85) + Math.random() * 0.5;
        }
        break;
      }
    }

    // separation: keep boss roughly in place unless charging
    this.root.position.copy(this.pos);
    this._animate(dt);
  }

  _updateCharge(dt) {
    const player = this._player;
    if (this._chargeDist === undefined || this.stateT < 0.02) this._chargeDist = 15;
    const speed = 28;
    const step = Math.min(this._chargeDist, speed * dt);
    this._chargeDist -= step;
    const nx = this.pos.x + this._chargeDir.x * step;
    const nz = this.pos.z + this._chargeDir.z * step;
    const r = Math.hypot(nx, nz);
    if (r > 40) {
      this.pos.x = nx / r * 40; this.pos.z = nz / r * 40;
      this._chargeDist = 0;
    } else {
      this.pos.x = nx; this.pos.z = nz;
    }
    this._chargeDist = this._chargeDist ?? 15;
    // dust + sparks
    if (this.fx && Math.random() < 0.7) {
      this.fx.dustBurst(new THREE.Vector3(this.pos.x, 0.15, this.pos.z), { count: 4, color: 0xb08a62, speed: 2.5, size: 2.2, life: 1.0, up: 0.4, spread: 1.2 });
    }
    this.wheels.forEach((w) => { w.rotation.x += dt * 18; });
    const d = Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
    if (!this._chargeHit && d < 3.0) {
      this._chargeHit = true;
      if (player.invulnerable > 0) {
        this._event('dodged', { move: this.move });
      } else if (player.parryTimer > 0) {
        this._event('parrySuccess', { move: this.move, perfect: player.parryAge < 0.17, point: this.pos.clone() });
      } else {
        this.options.onHitPlayer?.({ move: this.move, name: this.moveDef.name, damage: this.moveDef.damage, kind: 'charge' });
      }
    }
  }

  _animate(dt) {
    const t = this.animT;
    const m = this.move;
    const st = this.state;
    const tellK = st === 'tell' && this.moveDef ? clamp(this.stateT / this.moveDef.tell, 0, 1) : 0;

    // body idle motion
    const breathe = Math.sin(t * 1.7) * 0.012;
    this.torso.position.y = 1.0 + breathe + (this.phase === 3 ? 0 : 0);
    this.torso.rotation.x = 0.03 + Math.sin(t * 0.9) * 0.015;
    this.head.rotation.y = Math.sin(t * 0.6) * 0.12;
    this.head.rotation.x = -0.05;
    this.body.position.y = this.phase === 3 ? 0.0 : this.bodyBaseY;
    this.body.position.z = -0.05;

    // skirt sway
    this.skirt.rotation.x = Math.sin(t * 1.3) * 0.03;
    this.skirt.rotation.z = Math.sin(t * 1.1) * 0.025;

    // flag flutter
    if (this.flag && this.chariot.visible) {
      const base = this.flag.userData.base;
      const pos = this.flag.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = base[i * 3];
        pos.setZ(i, Math.sin(x * 3.6 - t * 3.2) * 0.2 * (x / 1.25) + Math.sin(x * 5.2 + t * 2.1) * 0.06);
      }
      pos.needsUpdate = true;
    }

    // ---- arms & body pose targets
    let LshX = 0.25, LshZ = 0.35, LelX = -0.35;   // left arm holds bow forward-left
    let RshX = 0.1, RshZ = -0.3, RelX = -0.2;
    let LshY = 0;
    // default: bow held diagonally across front
    LshX = 0.95; LshZ = 0.25; LelX = -0.55;
    RshX = 0.35; RshZ = -0.35; RelX = -0.9;

    if (m === 'sunArrow' && (st === 'tell' || st === 'strike')) {
      // draw Vijaya
      const k = st === 'tell' ? tellK : 1;
      LshX = 1.45; LshZ = 0.12; LelX = -0.12;
      RshX = 1.35; RshZ = -0.55 - k * 0.1; RelX = -1.15 - k * 1.1;
      this.torso.rotation.y = -0.35;
      this.head.rotation.y = 0.35;
    } else if (m === 'suryaStrike' && (st === 'tell' || st === 'strike')) {
      const k = st === 'tell' ? tellK : 1;
      LshX = 0.3; LshZ = 0.4; LelX = -0.4;
      RshX = 0.2 - k * 0.4; RshZ = -2.55; RelX = -0.1;
      this.torso.rotation.x = -0.08 * k;
    } else if (m === 'kavacaBurst' && (st === 'tell' || st === 'strike')) {
      const k = st === 'tell' ? tellK : 1;
      LshX = 0.1; LshZ = 1.15 + k * 0.4; LelX = -0.2;
      RshX = 0.1; RshZ = -1.15 - k * 0.4; RelX = -0.2;
      this.torso.rotation.x = -0.12 * k;
      this.body.position.y = this.bodyBaseY + (st === 'tell' ? k * 0.25 : 0);
    } else if (m === 'vasaviShakti' && (st === 'tell' || st === 'strike')) {
      const k = st === 'tell' ? tellK : 1;
      LshX = 2.7 * k; LshZ = 0.25; LelX = -0.3;
      RshX = 2.7 * k; RshZ = -0.25; RelX = -0.3;
      this.torso.rotation.x = -0.2 * k;
      this.body.position.y = this.bodyBaseY + Math.sin(k * Math.PI) * 0.35;
    } else if (m === 'finalSun' && (st === 'tell' || st === 'strike')) {
      LshX = 0.1; LshZ = 1.0; LelX = -0.2;
      RshX = 0.1; RshZ = -1.0; RelX = -0.2;
      this.body.position.y = this.bodyBaseY + tellK * 0.35;
    } else if (m === 'spearSweep' && (st === 'tell' || st === 'strike')) {
      const k = st === 'tell' ? tellK : 1;
      RshZ = -1.6 - k * 0.8; RshX = 0.4; RelX = -0.4;
      LshX = 0.5; LshZ = 0.5;
      this.torso.rotation.y = 0.5 * k;
    } else {
      this.torso.rotation.y = damp(this.torso.rotation.y, 0, 6, dt);
    }

    const sm = Math.min(1, dt * 10);
    this.armL.shoulder.rotation.x = lerp(this.armL.shoulder.rotation.x, LshX, sm);
    this.armL.shoulder.rotation.z = lerp(this.armL.shoulder.rotation.z, LshZ, sm);
    this.armL.elbow.rotation.x = lerp(this.armL.elbow.rotation.x, LelX, sm);
    this.armR.shoulder.rotation.x = lerp(this.armR.shoulder.rotation.x, RshX, sm);
    this.armR.shoulder.rotation.z = lerp(this.armR.shoulder.rotation.z, RshZ, sm);
    this.armR.elbow.rotation.x = lerp(this.armR.elbow.rotation.x, RelX, sm);

    // bow orientation in left hand: keep roughly vertical facing forward
    this.bow.rotation.set(Math.PI / 2, 0, Math.PI / 2);

    // wheels idle rotation
    if (this.chariot.visible && this.state !== 'strike') {
      this.wheels.forEach((w, i) => { w.rotation.x += dt * (i % 2 ? 0.25 : -0.25); });
    }

    // war horses: fly-gallop bob + swinging legs
    if (this.chariot.visible) {
      const charging = this.state === 'strike' && this.move === 'chariotCharge';
      const g = t * (charging ? 15 : 7.5);
      this.horseRig.position.y = Math.sin(g) * 0.05;
      this.horseRig.rotation.x = Math.sin(g + 0.8) * 0.028;
      const dm = this._dm || (this._dm = new THREE.Object3D());
      const lb = this._legBases;
      for (let i = 0; i < 2; i++) {
        const ph = this._horses[i].phase;
        for (let l = 0; l < 4; l++) {
          const idx = i * 4 + l;
          const b = lb[idx];
          dm.position.set(b[0], b[1], b[2]);
          const legPhase = l === 0 ? 0 : l === 1 ? Math.PI : l === 2 ? Math.PI * 0.55 : Math.PI * 1.55;
          dm.rotation.x = Math.sin(g + ph + legPhase) * (l < 2 ? 0.6 : 0.48);
          dm.rotation.z = 0;
          dm.updateMatrix();
          this.horseLegs.setMatrixAt(idx, dm.matrix);
          this.horseHooves.setMatrixAt(idx, dm.matrix);
        }
      }
      this.horseLegs.instanceMatrix.needsUpdate = true;
      this.horseHooves.instanceMatrix.needsUpdate = true;
    }

    // hit flinch
    if (this.hitFlash > 0.01) {
      this.torso.rotation.z = Math.sin(t * 60) * 0.05 * this.hitFlash;
    } else {
      this.torso.rotation.z = 0;
    }
  }

  _updateDeath(dt) {
    const k = clamp(this.stateT / 1.8, 0, 1);
    // sink to knees and fall
    this.body.rotation.x = -k * 1.15;
    this.body.position.y = this.bodyBaseY * (1 - k) - k * 0.6;
    this.body.position.z = -0.05 + k * 0.4;
    this.mats.gold.emissiveIntensity = 0.35 * (1 - k) + Math.sin(this.stateT * 32) * 0.15 * (1 - k);
    if (this.phase < 3) this.chariot.visible = k < 0.5;
    this.auraLight.intensity = Math.max(0, 1 - k) * 20;
    this.root.rotation.z = Math.sin(this.stateT * 3) * 0.04 * (1 - k);
  }
}
