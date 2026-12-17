import * as THREE from 'three';

// Cosmetic only. A bounded pool reuses the actual grass geometry and original
// transforms: no tip-only shader displacement, no taller blades, no new lights.
export class GrassPull {
  constructor(env) {
    this.env = env;
    this.groups = [];
    this.active = [];
    this.removed = [];
    this.cursor = 0;
    this.matrix = new THREE.Matrix4();
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.pos = new THREE.Vector3();
    this.rot = new THREE.Quaternion();
    this.scale = new THREE.Vector3();
    this.euler = new THREE.Euler();
  }

  _init() {
    if (this.groups.length) return;
    for (const source of this.env.grassMeshes) {
      const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
      const mesh = new THREE.InstancedMesh(source.geometry, material, 24);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 24;
      for (let i = 0; i < 24; i++) mesh.setMatrixAt(i, this.zero);
      this.env.scene.add(mesh);
      this.env.aoExclude.push(mesh);
      this.groups.push({ source, mesh, free: Array.from({ length: 24 }, (_, i) => i), cursor: 0 });
    }
  }

  update(dt) {
    if (dt <= 0) return;
    const v = this.env._vortex;
    if (v.cur > 0.05) {
      this._init();
      // At most 768 candidate reads and four detachments per frame; never walk
      // all 84k instances. Keep at most 96 airborne tufts / 384 uprooted roots.
      let spawned = 0;
      for (let n = 0; n < 768 && spawned < 4 && this.removed.length < 384; n++) {
        const group = this.groups[(this.cursor++) % this.groups.length];
        const source = group.source;
        if (!group.free.length || !source.count) continue;
        const index = group.cursor++ % source.count;
        source.getMatrixAt(index, this.matrix);
        this.matrix.decompose(this.pos, this.rot, this.scale);
        if (this.scale.y < 0.001 || Math.hypot(this.pos.x - v.x, this.pos.z - v.z) > v.r * 0.9) continue;
        if (!this.env.isFreshGround(this.pos.x, this.pos.z)) continue;
        const slot = group.free.pop();
        const original = this.matrix.clone();
        const color = new THREE.Color(); source.getColorAt(index, color);
        group.mesh.setColorAt(slot, color);
        group.mesh.instanceColor.needsUpdate = true;
        source.setMatrixAt(index, this.zero);
        source.instanceMatrix.addUpdateRange(index * 16, 16);
        source.instanceMatrix.needsUpdate = true;
        const record = { group, index, original };
        this.removed.push(record);
        this.active.push({ group, slot, pos: this.pos.clone(), scale: this.scale.clone(), quat: this.rot.clone(), age: 0,
          target: new THREE.Vector3(v.x, v.y, v.z), origin: this.pos.clone(), spin: Math.random() * 6.28 });
        spawned++;
      }
    }
    for (let i = this.active.length - 1; i >= 0; i--) {
      const a = this.active[i];
      a.age += dt;
      // If a later blast burns this source patch, no more debris rises from it.
      const alive = this.env.isFreshGround(a.origin.x, a.origin.z);
      if (a.age > 1.7 || !alive) {
        a.group.mesh.setMatrixAt(a.slot, this.zero);
        a.group.mesh.instanceMatrix.needsUpdate = true;
        a.group.free.push(a.slot);
        this.active.splice(i, 1);
        continue;
      }
      const k = Math.min(1, a.age / 1.6);
      const ease = 1 - Math.pow(1 - k, 2);
      a.pos.lerpVectors(a.origin, a.target, ease);
      const swirl = Math.sin(k * Math.PI) * 1.8;
      a.pos.x += Math.cos(a.spin + k * 9) * swirl;
      a.pos.z += Math.sin(a.spin + k * 9) * swirl;
      this.euler.set(k * 8 + a.spin, k * 5, k * 10);
      this.rot.setFromEuler(this.euler).multiply(a.quat);
      this.scale.copy(a.scale).multiplyScalar(1 - k * 0.95); // never larger than original
      this.matrix.compose(a.pos, this.rot, this.scale);
      a.group.mesh.setMatrixAt(a.slot, this.matrix);
      a.group.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  reset() {
    for (const r of this.removed) { r.group.source.setMatrixAt(r.index, r.original); r.group.source.instanceMatrix.needsUpdate = true; }
    this.removed.length = 0;
    this.active.length = 0;
    for (const group of this.groups) {
      group.free = Array.from({ length: 24 }, (_, i) => i); group.cursor = 0;
      for (let i = 0; i < 24; i++) group.mesh.setMatrixAt(i, this.zero);
      group.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
