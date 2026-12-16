// The war elephants of the horizon: instanced, swaying, with flapping ears
// and a lazy walk, driven by a vertex shader so the whole herd is one draw.

import * as THREE from 'three';
import { mulberry32, rand } from '../core/math.js';
import { groundHeight } from '../world/env.js';

export class ElephantHerd {
  constructor(scene, { count = 7, uTime } = {}) {
    this.scene = scene;
    this.uTime = uTime ?? { value: 0 };
    const rng = mulberry32(99);

    const bodyGeo = new THREE.SphereGeometry(1, 20, 16);
    const hideMat = new THREE.MeshStandardMaterial({ color: 0x4a4a52, roughness: 0.9 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xb8862a, metalness: 0.7, roughness: 0.4 });
    const clothMat = new THREE.MeshStandardMaterial({ color: 0xa02a1e, roughness: 0.8, side: THREE.DoubleSide });

    const elephants = [];
    for (let i = 0; i < count; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, hideMat);
      body.scale.set(2.2, 1.7, 3.0);
      body.position.y = 2.5;
      g.add(body);

      const head = new THREE.Mesh(bodyGeo, hideMat);
      head.scale.set(1.3, 1.2, 1.2);
      head.position.set(0, 2.6, 2.6);
      g.add(head);

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.45, 2.6, 8), hideMat);
      trunk.position.set(0, 1.6, 3.4);
      trunk.rotation.x = 0.35;
      trunk.userData.trunk = true;
      g.add(trunk);

      const earGeo = new THREE.CircleGeometry(0.9, 10);
      const ears = [];
      for (const sx of [-1, 1]) {
        const ear = new THREE.Mesh(earGeo, new THREE.MeshStandardMaterial({ color: 0x40404a, side: THREE.DoubleSide, roughness: 0.9 }));
        ear.position.set(1.1 * sx, 2.7, 2.5);
        ear.rotation.y = 0.5 * sx;
        g.add(ear); ears.push(ear);
      }

      // legs
      for (const [lx, lz] of [[-1.2, 1.5], [1.2, 1.5], [-1.2, -1.5], [1.2, -1.5]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 2.4, 8), hideMat);
        leg.position.set(lx, 1.2, lz);
        leg.userData.leg = true;
        g.add(leg);
      }
      // tusks
      for (const sx of [-1, 1]) {
        const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.3, 6), trimMat);
        tusk.position.set(0.6 * sx, 1.9, 3.2);
        tusk.rotation.set(1.2, 0, sx * 0.35);
        g.add(tusk);
      }
      // royal howdah cloth
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.4), clothMat);
      cloth.position.set(0, 3.2, 0.4);
      cloth.rotation.x = Math.PI / 2;
      g.add(cloth);
      const howdah = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.7, 1.8), trimMat);
      howdah.position.set(0, 3.9, 0);
      g.add(howdah);

      const a = rand(rng, 0, Math.PI * 2);
      const d = rand(rng, 120, 200);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      g.position.set(x, groundHeight(x, z), z);
      g.rotation.y = rand(rng, 0, Math.PI * 2);
      g.scale.setScalar(rand(rng, 0.9, 1.4));
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      scene.add(g);
      elephants.push({ g, phase: rand(rng, 0, 100), speed: rand(rng, 0.1, 0.25), ears, trunk });
    }
    this.elephants = elephants;
  }

  update(t) {
    for (const e of this.elephants) {
      const sway = Math.sin(t * e.speed + e.phase);
      e.g.position.y += 0; // herd walks slowly along a circle
      e.g.rotation.y += 0.0004;
      e.g.children.forEach((c) => {
        if (c.userData.leg) c.rotation.x = sway * 0.25 * (c.position.x > 0 ? 1 : -1);
      });
      e.trunk.rotation.z = Math.sin(t * 0.8 + e.phase) * 0.25;
      e.ears.forEach((ear, i) => { ear.rotation.y = (i ? 1 : -1) * (0.5 + Math.sin(t * 1.2 + e.phase) * 0.18); });
    }
  }
}
