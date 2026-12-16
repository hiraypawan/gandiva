// Draw-call reduction helper: accumulates many small procedural geometries per
// material and bakes them into one indexed BufferGeometry per material.
// Rigid sub-assemblies (chariot, Karna's torso/head/arms, first-person bow rig)
// keep their animated group hierarchy, but each group draws a handful of merged
// meshes instead of dozens of tiny ones.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function prep(geo, keep = null) {
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) {
    const n = geo.attributes.position.count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  if (keep) {
    const n = geo.attributes.position.count;
    for (const k of keep) {
      if (!geo.attributes[k]) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    }
  }
  for (const k of Object.keys(geo.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv' && !(keep && keep.includes(k))) geo.deleteAttribute(k);
  }
  if (geo.morphAttributes) {
    for (const k of Object.keys(geo.morphAttributes)) delete geo.morphAttributes[k];
  }
  if (!geo.index) {
    const n = geo.attributes.position.count;
    const arr = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
    for (let i = 0; i < n; i++) arr[i] = i;
    geo.setIndex(new THREE.BufferAttribute(arr, 1));
  }
  return geo;
}

export class MeshMerger {
  constructor({ attrs = null } = {}) { this.bags = new Map(); this.keep = attrs; }

  /** Add geometry (cloned & transformed) under a material. */
  add(mat, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const g = prep(geo.clone(), this.keep);
    _p.set(x, y, z);
    _q.setFromEuler(_e.set(rx, ry, rz));
    _s.set(sx, sy, sz);
    g.applyMatrix4(_m.compose(_p, _q, _s));
    let bag = this.bags.get(mat);
    if (!bag) { bag = []; this.bags.set(mat, bag); }
    bag.push(g);
    return this;
  }

  /** Add geometry oriented by a quaternion. */
  addQ(mat, geo, x, y, z, quat, sx = 1, sy = 1, sz = 1) {
    const g = prep(geo.clone(), this.keep);
    _p.set(x, y, z);
    _s.set(sx, sy, sz);
    g.applyMatrix4(_m.compose(_p, quat, _s));
    let bag = this.bags.get(mat);
    if (!bag) { bag = []; this.bags.set(mat, bag); }
    bag.push(g);
    return this;
  }

  /** Merge every material bag into one Mesh under `parent`. Returns the meshes. */
  build(parent, { castShadow = false, receiveShadow = false, name = '', shadowMats = null } = {}) {
    const meshes = [];
    for (const [mat, geos] of this.bags) {
      let merged = null;
      try {
        merged = mergeGeometries(geos, false);
      } catch (e) {
        console.warn('MeshMerger merge failed for', name, e);
      }
      for (const g of geos) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      const cs = shadowMats ? shadowMats.has(mat) : castShadow;
      mesh.castShadow = cs;
      mesh.receiveShadow = receiveShadow;
      if (name) mesh.name = name;
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.bags.clear();
    return meshes;
  }
}

/** Convert an array of {geo, mat, ...} into merged draws — convenience for tiny static groups. */
export function mergeStatic(parent, items, opts = {}) {
  const mm = new MeshMerger();
  for (const it of items) mm.add(it.mat, it.geo, it.x || 0, it.y || 0, it.z || 0, it.rx || 0, it.ry || 0, it.rz || 0, it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
  return mm.build(parent, opts);
}
