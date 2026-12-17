import * as THREE from 'three';

/**
 * Original fantasy arena landmark set-piece. This is presentation geometry, not
 * a collision/navmesh system; combat blockers are deliberately a later slice.
 */
export class ArenaLandmarks {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'astrafall-arena-landmarks';
    scene.add(this.root);
    this.time = 0;
    this._build();
  }

  _build() {
    const dark = new THREE.MeshStandardMaterial({ color: 0x263638, roughness: 0.54, metalness: 0.58, emissive: 0x081516, emissiveIntensity: 0.22 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xc49b5d, roughness: 0.32, metalness: 0.78, emissive: 0x3d2b13, emissiveIntensity: 0.2 });
    const crystal = new THREE.MeshStandardMaterial({ color: 0x75d6c7, roughness: 0.22, metalness: 0.2, emissive: 0x16776d, emissiveIntensity: 1.3, transparent: true, opacity: 0.86 });
    const glow = new THREE.MeshBasicMaterial({ color: 0x65dbc8, transparent: true, opacity: 0.34, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });

    // Low octagonal stage edges frame the encounter without blocking sightlines.
    const dais = new THREE.Mesh(new THREE.CylinderGeometry(19.5, 20.2, 0.12, 8, 1), dark);
    dais.position.y = 0.025;
    dais.rotation.y = Math.PI / 8;
    dais.receiveShadow = true;
    this.root.add(dais);
    for (const radius of [10.5, 18.4]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, radius === 10.5 ? 0.055 : 0.12, 8, 128), trim);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.105;
      this.root.add(ring);
    }

    // Fine inlaid radial seams give the ground a designed, legible center.
    const lineMat = new THREE.MeshBasicMaterial({ color: 0x79cabb, transparent: true, opacity: 0.17 });
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const line = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.012, 17), lineMat);
      line.position.set(Math.sin(a) * 9.6, 0.096, -Math.cos(a) * 9.6);
      line.rotation.y = a;
      this.root.add(line);
    }

    this.blockers = [];
    // waist-high crystal-break cover, off the central duel line
    for (const [x, z] of [[-7.5, -1.5], [7.5, -1.5], [-7.5, -6.5], [7.5, -6.5]]) {
      const halfX = 1.35, halfZ = 0.62, height = 1.45;
      const cover = new THREE.Mesh(new THREE.BoxGeometry(halfX * 2, height, halfZ * 2), dark);
      cover.position.set(x, height / 2, z);
      cover.rotation.y = (x < 0 ? -1 : 1) * 0.08;
      cover.castShadow = true;
      cover.receiveShadow = true;
      this.root.add(cover);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(halfX * 2 + 0.14, 0.09, halfZ * 2 + 0.14), trim);
      cap.position.set(x, height + 0.04, z);
      this.root.add(cap);
      this.blockers.push({ x, z, halfX, halfZ, height });
    }

    this.nodes = [];
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + Math.PI / 8;
      const x = Math.sin(a) * 23.4;
      const z = -Math.cos(a) * 23.4;
      const pillar = new THREE.Group();
      pillar.position.set(x, 0, z);
      this.blockers.push({ x, z, halfX: 0.9, halfZ: 0.9, height: 7.6 });
      pillar.rotation.y = -a;
      this.root.add(pillar);

      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 0.36, 6), dark);
      plinth.position.y = 0.18;
      pillar.add(plinth);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.86, 5.5, 6, 1), dark);
      shaft.position.y = 3.05;
      shaft.rotation.y = Math.PI / 6;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      pillar.add(shaft);
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.085, 7, 6), trim);
      collar.position.y = 5.45;
      collar.rotation.x = Math.PI / 2;
      pillar.add(collar);

      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 0), crystal);
      shard.position.y = 6.65;
      shard.scale.set(0.75, 1.5, 0.75);
      shard.rotation.set(0.18, a, 0.12);
      shard.castShadow = true;
      pillar.add(shard);
      const halo = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.022, 5, 48), glow);
      halo.position.y = 6.2;
      halo.rotation.x = Math.PI / 2;
      pillar.add(halo);
      this.nodes.push({ shard, halo, baseY: shard.position.y, phase: i * 0.72 });
    }

    // Four short edge markers add a subtle secondary rhythm at ground level.
    for (const [x, z] of [[-13, -13], [13, -13], [-13, 13], [13, 13]]) {
      const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), crystal);
      marker.position.set(x, 0.55, z);
      marker.scale.set(0.8, 1.45, 0.8);
      marker.rotation.z = 0.24;
      this.root.add(marker);
      this.nodes.push({ shard: marker, baseY: marker.position.y, phase: x * 0.08 + z * 0.04 });
    }
  }

  /** Resolve a circular actor against arena AABBs, sliding to the nearest edge. */
  resolveXZ(position, radius = 0.45) {
    for (let pass = 0; pass < 2; pass++) {
      for (const b of this.blockers) {
        const dx = position.x - b.x, dz = position.z - b.z;
        const ex = b.halfX + radius, ez = b.halfZ + radius;
        if (Math.abs(dx) >= ex || Math.abs(dz) >= ez) continue;
        const px = ex - Math.abs(dx), pz = ez - Math.abs(dz);
        if (px < pz) position.x = b.x + Math.sign(dx || 1) * ex;
        else position.z = b.z + Math.sign(dz || 1) * ez;
      }
    }
    return position;
  }

  /** True if a projectile segment crosses a solid arena volume. */
  segmentBlocked(from, to, pad = 0.04) {
    for (const b of this.blockers) {
      let lo = 0, hi = 1;
      const mins = [b.x - b.halfX - pad, 0, b.z - b.halfZ - pad];
      const maxs = [b.x + b.halfX + pad, b.height, b.z + b.halfZ + pad];
      const p = [from.x, from.y, from.z];
      const d = [to.x - from.x, to.y - from.y, to.z - from.z];
      let hit = true;
      for (let axis = 0; axis < 3; axis++) {
        if (Math.abs(d[axis]) < 1e-8) {
          if (p[axis] < mins[axis] || p[axis] > maxs[axis]) { hit = false; break; }
          continue;
        }
        let a = (mins[axis] - p[axis]) / d[axis];
        let c = (maxs[axis] - p[axis]) / d[axis];
        if (a > c) [a, c] = [c, a];
        lo = Math.max(lo, a); hi = Math.min(hi, c);
        if (lo > hi) { hit = false; break; }
      }
      if (hit && hi >= 0 && lo <= 1) return true;
    }
    return false;
  }

  update(dt, time = 0) {
    this.time = time;
    for (const node of this.nodes) {
      node.shard.rotation.y += dt * 0.26;
      node.shard.position.y = node.baseY + Math.sin(time * 1.15 + node.phase) * 0.11;
      if (node.halo) node.halo.rotation.z = time * 0.22 + node.phase;
    }
  }
}
