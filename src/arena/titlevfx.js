// The animated 3D title backdrop: a slowly turning mandala of light rings,
// orbiting energy nodes, a central bloom and drifting embers, hovering over the
// duelling ground behind the menu. Everything is additive and unlit, so it costs
// almost nothing and reads the same under the cinematic pass.

import * as THREE from 'three';

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.22, 'rgba(255,236,190,0.75)');
  grad.addColorStop(0.55, 'rgba(255,170,80,0.22)');
  grad.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class TitleVFX {
  constructor(scene, { center = new THREE.Vector3(0, 7.2, -13) } = {}) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.position.copy(center);
    scene.add(this.group);
    this.t = 0;

    const tex = glowTexture();

    // ---- concentric mandala rings, each on its own tilt + spin
    this.rings = [];
    const ringDefs = [
      { r: 9.5,  tube: 0.055, color: 0xffb457, tilt: 0.0,          spin: 0.055, op: 0.55 },
      { r: 7.4,  tube: 0.04,  color: 0xffd9a0, tilt: Math.PI * 0.18, spin: -0.09, op: 0.42 },
      { r: 5.2,  tube: 0.032, color: 0xff8a3c, tilt: -Math.PI * 0.26, spin: 0.14, op: 0.4 },
      { r: 3.1,  tube: 0.026, color: 0xfff0c8, tilt: Math.PI * 0.4,  spin: -0.2,  op: 0.35 },
    ];
    for (const d of ringDefs) {
      const geo = new THREE.TorusGeometry(d.r, d.tube, 8, 128);
      const mat = new THREE.MeshBasicMaterial({
        color: d.color, transparent: true, opacity: d.op,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const ring = new THREE.Mesh(geo, mat);
      ring.rotation.x = d.tilt;
      this.group.add(ring);
      this.rings.push({ ring, spin: d.spin, baseOp: d.op, tilt: d.tilt });
    }

    // ---- orbiting nodes
    this.nodes = [];
    const nodeGeo = new THREE.SphereGeometry(0.1, 8, 8);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xfff4d0 : 0xffa64a,
        transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const node = new THREE.Mesh(nodeGeo, mat);
      this.group.add(node);
      this.nodes.push({
        node,
        radius: 4.2 + (i % 5) * 1.5,
        speed: 0.12 + (i % 4) * 0.05,
        phase: (i / 14) * Math.PI * 2,
        bob: 0.5 + (i % 3) * 0.35,
        tilt: (i % 4) * 0.35 - 0.5,
      });
    }

    // ---- central bloom
    this.core = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, color: 0xffd9a0, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.core.scale.setScalar(6.5);
    this.group.add(this.core);

    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, color: 0xff8a3c, transparent: true, opacity: 0.45,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.halo.scale.setScalar(15);
    this.group.add(this.halo);

    // ---- drifting embers
    const N = 140;
    const arr = new Float32Array(N * 3);
    this.emberSpeed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 2 + Math.random() * 13;
      arr[i * 3] = Math.cos(a) * r;
      arr[i * 3 + 1] = (Math.random() - 0.5) * 12;
      arr[i * 3 + 2] = Math.sin(a) * r * 0.5;
      this.emberSpeed[i] = 0.25 + Math.random() * 0.85;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    this.embers = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.22, map: tex, color: 0xffc070,
      transparent: true, opacity: 0.7, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true,
    }));
    this.group.add(this.embers);

    this.group.visible = false;
  }

  setVisible(v) { this.group.visible = v; }

  update(dt, time = this.t) {
    this.t += dt;
    const t = this.t;
    if (!this.group.visible) return;

    for (const r of this.rings) {
      r.ring.rotation.z += r.spin * dt;
      r.ring.rotation.x = r.tilt + Math.sin(t * 0.35 + r.baseOp * 10) * 0.06;
      r.ring.material.opacity = r.baseOp * (0.75 + Math.sin(t * 0.9 + r.spin * 20) * 0.25);
    }

    for (const n of this.nodes) {
      const a = t * n.speed + n.phase;
      const x = Math.cos(a) * n.radius;
      const z = Math.sin(a) * n.radius * 0.55;
      const y = Math.sin(a * 1.7 + n.phase) * n.bob + n.tilt * 2;
      n.node.position.set(x, y, z);
      n.node.material.opacity = 0.55 + Math.sin(t * 2.2 + n.phase) * 0.4;
    }

    const pulse = 1 + Math.sin(t * 1.1) * 0.06;
    this.core.scale.setScalar(6.5 * pulse);
    this.core.material.opacity = 0.75 + Math.sin(t * 1.7) * 0.18;
    this.halo.scale.setScalar(15 * (1 + Math.sin(t * 0.7) * 0.05));
    this.halo.material.opacity = 0.32 + Math.sin(t * 0.9) * 0.1;

    const pos = this.embers.geometry.attributes.position;
    for (let i = 0; i < this.emberSpeed.length; i++) {
      let y = pos.getY(i) + this.emberSpeed[i] * dt * 2.2;
      if (y > 7) y = -7;
      pos.setY(i, y);
    }
    pos.needsUpdate = true;

    this.group.rotation.y = Math.sin(t * 0.08) * 0.16;
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      o.geometry?.dispose?.();
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose?.());
      else o.material?.dispose?.();
    });
  }
}
