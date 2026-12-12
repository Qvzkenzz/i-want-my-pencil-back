import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

let lib = null;
const tiny = /(eye|brow|mouth|nose|button|ring|label|tip|bridge|lens|handle|plate|chalk|stem|crater|tine|screen|knob)/i;

export async function loadModels(onProgress) {
  const gltf = await new GLTFLoader().loadAsync('/models/world.glb', (e) => {
    if (e.total) onProgress && onProgress(e.loaded / e.total);
  });
  lib = gltf.scene;
  lib.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = !tiny.test(o.name);
      o.receiveShadow = true;
      const m = o.material;
      m.flatShading = true;
      if (m.metalness > 0.5) { m.metalness = 0.55; m.roughness = Math.max(m.roughness, 0.35); }
      if (m.name === 'car_glass' || m.name === 'school_win') { m.transparent = true; m.opacity = m.name === 'car_glass' ? 0.55 : 0.85; m.roughness = 0.08; }
      if (m.name === 'lens') { m.transparent = true; m.opacity = 0.35; }
      if (m.emissiveIntensity !== undefined && m.emissive && m.emissive.getHex() !== 0) m.emissiveIntensity = 0.9;
      m.needsUpdate = true;
    }
  });
}

/** Deep clone of a named root model with its root transform reset. Shares geometry/material. */
export function getModel(name) {
  const src = lib.getObjectByName(name);
  if (!src) throw new Error('missing model ' + name);
  const c = src.clone(true);
  c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.scale.set(1, 1, 1);
  return c;
}

/** Clone materials on a model so it can be tinted independently. */
export function uniqueMaterials(root) {
  const map = new Map();
  root.traverse((o) => {
    if (o.isMesh) {
      if (!map.has(o.material)) map.set(o.material, o.material.clone());
      o.material = map.get(o.material);
    }
  });
  return root;
}
export function findMat(root, name) {
  let m = null; root.traverse((o) => { if (o.isMesh && o.material.name === name) m = o.material; }); return m;
}

function cleanGeo(g) {
  const out = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal') out.deleteAttribute(k);
  return out;
}

/** Merge every mesh under root into one mesh per material (static geometry, few draw calls). */
export function bakeStatic(root, { cast = true, receive = true, skip = null, consumed = null } = {}) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  const m4 = new THREE.Matrix4();
  const walk = (o, fn) => { if (skip && skip.has(o) && o !== root) return; fn(o); for (const c of o.children) walk(c, fn); };
  walk(root, (o) => {
    if (!o.isMesh || !o.visible) return;
    if (consumed) consumed.push(o);
    const g = cleanGeo(o.geometry);
    g.applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld));
    if (!groups.has(o.material)) groups.set(o.material, []);
    groups.get(o.material).push(g);
  });
  const out = new THREE.Group();
  for (const [mat, geos] of groups) {
    const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
    mesh.castShadow = cast; mesh.receiveShadow = receive;
    out.add(mesh);
  }
  return out;
}

/** Build InstancedMeshes (one per material) for a model at many transforms. */
export function instanceModel(name, matrices, { cast = true, receive = true } = {}) {
  const src = getModel(name);
  const baked = bakeStatic(src);
  const out = new THREE.Group();
  baked.children.forEach((m) => {
    const im = new THREE.InstancedMesh(m.geometry, m.material, matrices.length);
    matrices.forEach((mx, i) => im.setMatrixAt(i, mx));
    im.castShadow = cast; im.receiveShadow = receive;
    im.computeBoundingSphere();
    out.add(im);
  });
  return out;
}

/** Collapse a model into one BufferGeometry with baked vertex colours (for huge instancing like grass). */
export function vertexColorGeometry(name) {
  const src = getModel(name); src.updateMatrixWorld(true);
  const geos = [];
  src.traverse((o) => {
    if (!o.isMesh) return;
    const g = cleanGeo(o.geometry); g.applyMatrix4(o.matrixWorld);
    const n = g.attributes.position.count, col = new Float32Array(n * 3), c = o.material.color;
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g);
  });
  return mergeGeometries(geos);
}

/** Reduce draw calls of a mostly-static character: merge body + each live pivot's subtree. */
export function compactRig(rig, live = ['head', 'armR']) {
  const pivots = live.map((n) => rig.p[n]);
  const skip = new Set(pivots);
  for (const L of pivots) {
    const used = [];
    const g = bakeStatic(L, { skip, consumed: used });
    used.forEach((m) => m.removeFromParent());
    L.add(g);
  }
  const used = [];
  const body = bakeStatic(rig.model, { skip, consumed: used });
  used.forEach((m) => m.removeFromParent());
  rig.model.add(body);
}

/* ---------------- character rig ---------------- */
const PARTS = ['thighL', 'thighR', 'shinL', 'shinR', 'torso', 'head', 'armL', 'armR', 'forearmL', 'forearmR', 'handL', 'handR'];
export class Rig {
  constructor(prefix, model) {
    this.model = model || getModel('M_' + prefix);
    this.root = new THREE.Group();          // world placement (position + yaw)
    this.root.add(this.model);              // model local offsets (bob / sitting height)
    this.p = {};
    for (const n of PARTS) this.p[n] = this.model.getObjectByName(prefix + '_' + n);
    for (const n of PARTS) this.p[n].rotation.order = 'YXZ';
    this.base = {}; for (const n of PARTS) this.base[n] = this.p[n].position.clone();
    this.walkPhase = 0;
  }
  zero() { for (const n of PARTS) this.p[n].rotation.set(0, 0, 0); this.model.position.set(0, 0, 0); this.model.rotation.set(0, 0, 0); }
  r(n, x = 0, y = 0, z = 0) { this.p[n].rotation.set(x, y, z); }
  idle(t, amt = 1) {
    const b = Math.sin(t * 1.7) * 0.02 * amt;
    this.r('armL', 0.04, 0, 0.09); this.r('armR', 0.04, 0, -0.09);
    this.r('forearmL', -0.18); this.r('forearmR', -0.18);
    this.r('torso', b, 0, 0); this.r('head', -b * 0.5, Math.sin(t * 0.6) * 0.12 * amt, 0);
    this.r('thighL'); this.r('thighR'); this.r('shinL'); this.r('shinR');
  }
  walk(dt, speed, run = 0) {
    const amt = Math.min(1, speed / 2.2);
    this.walkPhase += dt * (2.2 + speed * 1.55);
    const ph = this.walkPhase, s = Math.sin(ph), c = Math.cos(ph);
    const A = (0.5 + 0.25 * run) * amt;
    this.r('thighL', -s * A); this.r('thighR', s * A);
    this.r('shinL', Math.max(0, c) * 1.05 * amt + 0.05); this.r('shinR', Math.max(0, -c) * 1.05 * amt + 0.05);
    this.r('armL', s * 0.55 * amt, 0, 0.08); this.r('armR', -s * 0.55 * amt, 0, -0.08);
    this.r('forearmL', -0.35 * amt - 0.15); this.r('forearmR', -0.35 * amt - 0.15);
    this.r('torso', 0.06 * amt + run * 0.12, s * 0.09 * amt, 0);
    this.r('head', -0.05 * amt, -s * 0.05 * amt, 0);
    this.model.position.y = Math.abs(s) * 0.045 * amt;
    return ph;
  }
  sit(seatH = 0.46) {
    this.r('thighL', -1.52, 0, 0.04); this.r('thighR', -1.52, 0, -0.04);
    this.r('shinL', 1.5); this.r('shinR', 1.5);
    this.r('torso', 0.1); this.r('head', 0.15);
    this.r('armL', -0.75, 0, 0.12); this.r('armR', -0.75, 0, -0.12);
    this.r('forearmL', -0.95); this.r('forearmR', -0.95);
    const s = this.model.scale.y;
    this.model.position.y = seatH - 0.64 * s;
  }
}
