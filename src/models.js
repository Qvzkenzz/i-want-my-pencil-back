import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

/*
 * Model library.
 *  - world.glb (Higgsfield 3D Jutsu): classroom shell + instanced field grass blade.
 *  - v2/*.glb: Hyper3D Rodin models (characters rigged + animated by Rodin, props, school, fence, shop items)
 *    and the user's own models (car, shop stall, sell cart, nature pack).
 * Every v2 model is normalised to the size / origin / facing the game expects, so placement code stays simple.
 */
let lib = null;
const tmpl = new Map();      // name -> normalised Group template
const chars = new Map();     // kind -> { scene, clips, h0, y0 }
const tiny = /(eye|brow|mouth|nose|button|ring|label|tip|bridge|lens|handle|plate|chalk|stem|crater|tine|screen|knob)/i;

const V2 = '/models/v2/';
// name: [file, fit]   fit: { h | len | box:[w,h,d] , rot:[x,y,z] (applied first), origin:'bottom'|'center' }
const PROPS = {
  M_pencil: ['pencil', { len: 0.19, origin: 'center' }],          // long axis -> Y, tip at -Y (fixed in code)
  M_desk: ['desk', { box: [0.76, 0.75, 0.55] }],
  M_chair: ['chair', { h: 0.86 }],
  M_school: ['school', { h: 12.1 }],
  M_fence: ['fence', { box: [3.12, 1.1, 0.24] }],
  M_car: ['car', { len: 3.96 }],
  M_shop: ['shopstall', { h: 3.3 }],
  M_sellcart: ['sellcart', { h: 2.4 }],
  M_rake: ['rake', { h: 1.45 }],
  M_detector: ['detector', { h: 1.05 }],
  M_mower: ['mower', { len: 1.55 }],
  M_sack: ['sack', { h: 0.62 }],
  M_backpack: ['backpack', { h: 0.55 }],
  M_wheelbarrow: ['wheelbarrow', { len: 1.5 }],
  M_coin: ['coin', { h: 0.2, origin: 'center' }],
  I_gloves: ['gloves', { h: 1, origin: 'center' }], I_sneakers: ['sneakers', { h: 1, origin: 'center' }],
  I_deal: ['deal', { h: 1, origin: 'center' }],
};
// nature pack (user model) node -> game name + target height
const NATURE = {
  N_tree_green: 4.4, N_tree_orange: 4.2, N_tree_lime: 4.0, N_pine_a: 5.2, N_pine_b: 3.8, N_tree_dead: 3.6,
  N_stump: 0.7, N_log: 0.45, N_hay: 0.75, N_scarecrow: 1.9, N_sign: 1.75, N_butterfly: 0.05, N_bird: 0.3, N_moon: 2,
  N_bush_berry: 1.0, N_bush_leaf: 0.95, N_flower_y: 0.45, N_flower_p: 0.47, N_flower_w: 0.44, N_flower_v: 0.45,
  N_flowers: 0.5, N_grass: 0.7, N_mush: 0.42, N_pond: 0.3, N_rock_a: 0.75, N_rock_moss: 0.8, N_rock_b: 0.5, N_rock_flat: 0.25, N_rock_moss2: 0.55,
};
const ALIAS = { M_tree: 'N_tree_green', M_pine: 'N_pine_a', M_bush: 'N_bush_berry', M_rock: 'N_rock_a', M_flower: 'N_flower_y', M_moon: 'N_moon', M_signpost: 'N_sign' };

export const CHAR_FILES = { student: 'student', teacher: 'teacher', mate1: 'mate1', mate2: 'mate2' };
const CHAR_H = { student: 1.5, teacher: 1.82, mate1: 1.46, mate2: 1.5 };
export const CLIPS = {
  student: { idle: 'human_000093', walk: 'human_000089', run: 'human_000200', fidget: 'human_000056', throw: 'human_000064', pick: 'human_000129', jump: 'human_000030', sad: 'human_000050', cheer: 'human_000015', hit: 'human_000026' },
  teacher: { idle: 'human_000093', walk: 'human_000089', point: 'human_000041', tap: 'human_000063', happy: 'human_000025' },
  mate: { sit: 'human_000085', shake: 'human_000080', fidget: 'human_000056' },
};

function prepMaterials(root, { shadows = true } = {}) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = shadows; o.receiveShadow = true;
    const g = o.geometry;
    if (!g.attributes.normal) g.computeVertexNormals();
    const m = o.material;
    m.flatShading = true;
    if (m.map) { m.map.colorSpace = THREE.SRGBColorSpace; m.map.anisotropy = 4; }
    m.metalness = 0; m.roughness = Math.max(m.roughness ?? 0.85, 0.75);
    m.needsUpdate = true;
  });
}

function normalise(src, fit) {
  const inner = src;
  if (fit.rot) inner.rotation.set(...fit.rot);
  inner.updateMatrixWorld(true);
  let b = new THREE.Box3().setFromObject(inner);
  const sz = b.getSize(new THREE.Vector3());
  const sc = new THREE.Vector3(1, 1, 1);
  if (fit.box) sc.set(fit.box[0] / sz.x, fit.box[1] / sz.y, fit.box[2] / sz.z);
  else if (fit.len) sc.setScalar(fit.len / Math.max(sz.x, sz.y, sz.z));
  else sc.setScalar(fit.h / sz.y);
  const g = new THREE.Group();
  const holder = new THREE.Group(); holder.scale.copy(sc); holder.add(inner);
  g.add(holder);
  g.updateMatrixWorld(true);
  b = new THREE.Box3().setFromObject(g);
  const c = b.getCenter(new THREE.Vector3());
  holder.position.set(-c.x, fit.origin === 'center' ? -c.y : -b.min.y, -c.z);
  return g;
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
export async function loadModels(onProgress) {
  const files = ['/models/world.glb', ...new Set([...Object.values(PROPS).map((p) => V2 + p[0] + '.glb'), V2 + 'nature.glb', ...Object.values(CHAR_FILES).map((f) => V2 + f + '.glb')])];
  const prog = new Array(files.length).fill(0), sizes = new Array(files.length).fill(1);
  const res = await Promise.all(files.map((f, i) => loader.loadAsync(f, (e) => {
    if (e.total) { prog[i] = e.loaded; sizes[i] = e.total; onProgress && onProgress(prog.reduce((a, b) => a + b, 0) / sizes.reduce((a, b) => a + b, 0)); }
  })));
  const byFile = new Map(files.map((f, i) => [f, res[i]]));

  // old Jutsu library (classroom + grass blade)
  lib = byFile.get('/models/world.glb').scene;
  lib.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = !tiny.test(o.name); o.receiveShadow = true;
      const m = o.material; m.flatShading = true;
      if (m.metalness > 0.5) { m.metalness = 0.55; m.roughness = Math.max(m.roughness, 0.35); }
      if (m.name === 'car_glass' || m.name === 'school_win') { m.transparent = true; m.opacity = 0.85; m.roughness = 0.08; }
      if (m.emissive && m.emissive.getHex() !== 0) m.emissiveIntensity = 0.9;
      m.needsUpdate = true;
    }
  });

  for (const [name, [file, fit]] of Object.entries(PROPS)) {
    const s = byFile.get(V2 + file + '.glb').scene.clone(true);
    prepMaterials(s);
    if (name === 'M_pencil') {
      // Rodin pencil lies along X. Find the sharpened end (thinner cross-section) and point it at -Y.
      s.updateMatrixWorld(true);
      const pts = []; s.traverse((o) => { if (o.isMesh) { const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld)); } });
      const b = new THREE.Box3().setFromPoints(pts), L = b.max.x - b.min.x;
      const rad = (x0, x1) => { let r = 0, n = 0; for (const p of pts) if (p.x >= x0 && p.x <= x1) { r += Math.hypot(p.y, p.z); n++; } return n ? r / n : 0; };
      const tipAtMinX = rad(b.min.x, b.min.x + L * 0.08) < rad(b.max.x - L * 0.08, b.max.x);
      s.rotation.set(0, 0, tipAtMinX ? Math.PI / 2 : -Math.PI / 2); // +X -> +Y ; tip end ends up at -Y
    }
    tmpl.set(name, normalise(s, fit));
  }
  const nat = byFile.get(V2 + 'nature.glb').scene;
  for (const [n, h] of Object.entries(NATURE)) {
    const node = nat.getObjectByName(n);
    if (!node) { console.warn('nature node missing', n); continue; }
    const s = node.clone(true); s.position.set(0, 0, 0);
    prepMaterials(s, { shadows: !/flower|grass|butterfly/.test(n) });
    tmpl.set(n, normalise(s, n === 'N_moon' ? { h, origin: 'center' } : { h }));
  }
  for (const [kind, f] of Object.entries(CHAR_FILES)) {
    const gl = byFile.get(V2 + f + '.glb');
    prepMaterials(gl.scene);
    gl.scene.traverse((o) => { if (o.isSkinnedMesh) { o.frustumCulled = false; } });
    gl.scene.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(gl.scene);
    chars.set(kind, { scene: gl.scene, clips: gl.animations, h0: b.max.y - b.min.y, y0: b.min.y });
  }
}

/** Deep clone of a named model (normalised). Shares geometry/material. */
export function getModel(name) {
  name = ALIAS[name] || name;
  if (tmpl.has(name)) return tmpl.get(name).clone(true);
  const src = lib.getObjectByName(name);
  if (!src) throw new Error('missing model ' + name);
  const c = src.clone(true);
  c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.scale.set(1, 1, 1);
  return c;
}
export const hasModel = (n) => tmpl.has(ALIAS[n] || n);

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

/** Rotate the hue of a (textured) material in the shader – used to repaint the parked cars. */
export function hueShift(root, hue, sat = 1) {
  uniqueMaterials(root);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        { vec3 c = diffuseColor.rgb; float a = ${hue.toFixed(4)};
          const vec3 k = vec3(0.57735);
          float ca = cos(a);
          c = c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
          float l = dot(c, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = max(mix(vec3(l), c, ${sat.toFixed(3)}), 0.0); }`);
    };
    m.customProgramCacheKey = () => 'hue' + hue.toFixed(3) + sat.toFixed(2);
  });
  return root;
}

/** attribute -> plain Float32 (meshopt-quantised attributes are normalised ints; baking transforms into them would clamp) */
function toFloat(a) {
  if (a.array instanceof Float32Array && !a.normalized && !a.isInterleavedBufferAttribute) return a;
  const n = a.count, k = a.itemSize, arr = new Float32Array(n * k);
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) arr[i * k + j] = a.getComponent ? a.getComponent(i, j) : [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)][j];
  return new THREE.BufferAttribute(arr, k);
}
function cleanGeo(g) {
  const out = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(out.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) out.deleteAttribute(k);
  for (const k of Object.keys(out.attributes)) out.setAttribute(k, toFloat(out.attributes[k]));
  if (!out.attributes.normal) out.computeVertexNormals();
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
    if (!o.isMesh || !o.visible || o.isSkinnedMesh) return;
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
  const out = new THREE.Group();
  if (!matrices.length) return out;
  const baked = bakeStatic(getModel(name));
  baked.children.forEach((m) => {
    const im = new THREE.InstancedMesh(m.geometry, m.material, matrices.length);
    matrices.forEach((mx, i) => im.setMatrixAt(i, mx));
    im.castShadow = cast; im.receiveShadow = receive;
    im.computeBoundingSphere();
    out.add(im);
  });
  return out;
}
/** Spread matrices over several model variants: variants = [[name, weight], ...] */
export function instanceVariants(variants, matrices, opts, rnd = Math.random) {
  const tot = variants.reduce((a, v) => a + v[1], 0);
  const buckets = variants.map(() => []);
  for (const m of matrices) {
    let r = rnd() * tot, i = 0;
    while (i < variants.length - 1 && r > variants[i][1]) { r -= variants[i][1]; i++; }
    buckets[i].push(m);
  }
  const g = new THREE.Group();
  variants.forEach((v, i) => g.add(instanceModel(v[0], buckets[i], opts)));
  return g;
}

/** Collapse a model into one BufferGeometry with baked vertex colours (for huge instancing like grass). */
export function vertexColorGeometry(name) {
  const src = getModel(name); src.updateMatrixWorld(true);
  const geos = [];
  src.traverse((o) => {
    if (!o.isMesh) return;
    const g = cleanGeo(o.geometry); g.applyMatrix4(o.matrixWorld);
    if (g.attributes.uv) g.deleteAttribute('uv');
    const n = g.attributes.position.count, col = new Float32Array(n * 3), c = o.material.color;
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g);
  });
  return mergeGeometries(geos);
}

/* ================= skinned characters (Hyper3D Rodin rig + animation clips) ================= */
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

export class Char {
  /** kind: student | teacher | mate1 | mate2 */
  constructor(kind) {
    const C = chars.get(kind);
    this.kind = kind;
    this.H = CHAR_H[kind];
    this.s = this.H / C.h0;
    this.root = new THREE.Group();            // world placement (position + yaw)
    this.model = new THREE.Group();           // local offsets (sitting height, bob)
    this.body = SkeletonUtils.clone(C.scene); // skinned mesh + skeleton
    this.body.scale.setScalar(this.s);
    this.body.position.y = -C.y0 * this.s;
    this.model.add(this.body); this.root.add(this.model);
    this.bones = {};
    this.body.traverse((o) => { if (o.isBone) this.bones[o.name] = o; if (o.isSkinnedMesh) { o.castShadow = true; o.frustumCulled = false; } });
    this.mixer = new THREE.AnimationMixer(this.body);
    const map = CLIPS[kind] || CLIPS.mate;
    this.actions = {};
    for (const [nm, id] of Object.entries(map)) {
      const clip = C.clips.find((c) => c.name === id);
      if (clip) this.actions[nm] = this.mixer.clipAction(clip);
    }
    this.cur = null; this.headYaw = 0; this.headPitch = 0; this.spineYaw = 0;
    this.root.updateMatrixWorld(true);
  }
  bone(n) { return this.bones[n]; }
  /** crossfade to a clip. opts: fade, loop (bool), speed, at (start time), clamp */
  play(name, { fade = 0.3, loop = true, speed = 1, at = 0, restart = false } = {}) {
    const a = this.actions[name];
    if (!a) return null;
    if (this.cur === a && !restart) { a.timeScale = speed; return a; }
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !loop;
    a.timeScale = speed; a.time = at;
    a.enabled = true; a.setEffectiveWeight(1);
    if (this.cur && fade > 0) { a.play(); this.cur.crossFadeTo(a, fade, false); }
    else { if (this.cur) this.cur.stop(); a.play(); }
    this.cur = a; this.curName = name;
    return a;
  }
  get time() { return this.cur ? this.cur.time : 0; }
  duration(name) { return this.actions[name] ? this.actions[name].getClip().duration : 0; }
  update(dt) {
    this.mixer.update(dt);
    if (this.headYaw || this.headPitch || this.spineYaw) {
      this.root.updateMatrixWorld(true);
      if (this.spineYaw) this.turnBone('Spine1', UP, this.spineYaw);
      if (this.headYaw) this.turnBone('Neck', UP, this.headYaw * 0.4), this.turnBone('Head', UP, this.headYaw * 0.6);
      if (this.headPitch) {
        const right = _v.set(1, 0, 0).applyQuaternion(this.root.getWorldQuaternion(_q2));
        this.turnBone('Head', right.clone(), this.headPitch);
      }
    }
  }
  /** rotate a bone about a WORLD axis (applied on top of the animation) */
  turnBone(name, axis, ang) {
    const b = this.bones[name]; if (!b) return;
    b.parent.updateWorldMatrix(true, false);
    b.parent.getWorldQuaternion(_q);
    _q2.setFromAxisAngle(axis, ang);
    // local' = P^-1 * R * P * local
    const P = _q.clone();
    b.quaternion.premultiply(P).premultiply(_q2).premultiply(P.invert());
    b.updateMatrixWorld(true);
  }
  /** sample the pose of clip `name` at time t (no blending) – used to measure poses */
  pose(name, t) {
    this.mixer.stopAllAction();
    const a = this.actions[name]; a.reset(); a.play(); a.time = t; a.paused = false;
    this.mixer.update(0);
    this.cur = a; this.curName = name;
    this.root.updateMatrixWorld(true);
  }
  worldOf(name, out = new THREE.Vector3()) { this.root.updateMatrixWorld(true); return this.bones[name].getWorldPosition(out); }
  /**
   * Attach obj to a bone so that, in the BIND pose with the character at the origin facing +Z,
   * it sits at the given world-space transform. The animation then carries it naturally.
   */
  attach(obj, boneName, worldPos, worldQuat = new THREE.Quaternion(), worldScale = 1) {
    if (!this._bind) {
      // capture bind-pose bone matrices once (character at origin, unscaled root)
      const saved = [this.root.position.clone(), this.root.quaternion.clone(), this.model.position.clone()];
      this.root.position.set(0, 0, 0); this.root.quaternion.identity(); this.model.position.set(0, 0, 0);
      this.mixer.stopAllAction(); this.cur = null;
      this.body.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.pose(); });
      this.root.updateMatrixWorld(true);
      this._bind = {}; for (const [n, b] of Object.entries(this.bones)) this._bind[n] = b.matrixWorld.clone();
      this.root.position.copy(saved[0]); this.root.quaternion.copy(saved[1]); this.model.position.copy(saved[2]);
      this.root.updateMatrixWorld(true);
    }
    const B = this._bind[boneName];
    _m.compose(worldPos, worldQuat, new THREE.Vector3(worldScale, worldScale, worldScale));
    const L = B.clone().invert().multiply(_m);
    L.decompose(obj.position, obj.quaternion, obj.scale);
    this.bones[boneName].add(obj);
    return obj;
  }
  bindPos(name) { if (!this._bind) this.attach(new THREE.Object3D(), 'Hips', new THREE.Vector3()); return new THREE.Vector3().setFromMatrixPosition(this._bind[name]); }
}

/** Find the time in a clip where fn(char) is maximal (sampled) */
export function findClipTime(ch, clip, score, n = 60) {
  let best = -Infinity, bt = 0;
  const d = ch.duration(clip);
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * d;
    ch.pose(clip, t);
    const s = score(ch, t);
    if (s > best) { best = s; bt = t; }
  }
  return bt;
}
