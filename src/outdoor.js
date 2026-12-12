import * as THREE from 'three';
import { getModel, bakeStatic, instanceModel, uniqueMaterials } from './models.js';
import { textTexture, sstep } from './core.js';

export const FIELD = { cx: 0, cz: 330, hx: 40, hz: 40 };
export const GRASS_AREA = { x0: -37.5, x1: 37.5, z0: 303, z1: 368 };
export const GATE = new THREE.Vector3(0, 0, 290);
export const SHOP_POS = new THREE.Vector3(-13, 0, 300);
export const SELL_POS = new THREE.Vector3(13, 0, 300);
export const CAR_START = new THREE.Vector3(6, 0, 15);
export const PARK_SPOT = new THREE.Vector3(-6, 0, 283);
export const MOON_POS = new THREE.Vector3(300, 900, 760);
export const MOON_R = 80;
export const SCHOOL_WINDOW = new THREE.Vector3(7.5, 5.3, 5.0); // 2nd-floor window, front face

const ROAD_PTS = [[6, 12], [9, 40], [22, 74], [16, 114], [-10, 150], [-20, 190], [-8, 230], [0, 260], [0, 287]]
  .map(([x, z]) => new THREE.Vector3(x, 0, z));
export const road = new THREE.CatmullRomCurve3(ROAD_PTS, false, 'centripetal');
export const roadSamples = road.getSpacedPoints(400);
export const colliders = []; // {x,z,r}

export function distToRoad(x, z) {
  let best = 1e9;
  for (let i = 0; i < roadSamples.length; i += 1) {
    const p = roadSamples[i]; const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
function inField(x, z, m = 0) { return Math.abs(x - FIELD.cx) < FIELD.hx + m && Math.abs(z - FIELD.cz) < FIELD.hz + m; }
function inPark(x, z, m = 0) { return x > -16 - m && x < 16 + m && z > -8 - m && z < 24 + m; }
function inPen(x, z, m = 0) { return Math.abs(x) < 16 + m && z > 270 - m && z < 292 + m; }
export function isFlatZone(x, z, m = 0) { return inField(x, z, m) || inPark(x, z, m) || inPen(x, z, m) || distToRoad(x, z) < 8 + m; }

function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function noise(x, z) {
  return Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.017 - 0.7) * 0.6 + Math.sin(x * 0.047 + z * 0.031) * 0.3 + Math.sin(z * 0.09 - x * 0.06) * 0.12;
}
export function heightAt(x, z) {
  const dr = distToRoad(x, z);
  let flat = Math.min(dr - 8, 999);
  if (inField(x, z, 14)) flat = -1; if (inPark(x, z, 14)) flat = -1; if (inPen(x, z, 10)) flat = -1;
  if (flat <= 0) return 0;
  const k = sstep(0, 60, flat);
  const far = Math.hypot(x, z - 150);
  return k * (noise(x, z) * 7 + 3) * 1 + sstep(380, 700, far) * 70 * (0.6 + 0.4 * noise(x * 2, z * 2));
}

export function buildOutdoor() {
  const world = new THREE.Group(); world.name = 'outdoor';

  /* ---- terrain ---- */
  {
    const size = 1800, seg = 110;
    const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2); g.translate(0, 0, 150);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, heightAt(x, z) - 0.02);
    }
    const ng = g.toNonIndexed(); ng.computeVertexNormals();
    const p2 = ng.attributes.position, col = new Float32Array(p2.count * 3);
    const cA = new THREE.Color('#79b648'), cB = new THREE.Color('#5d9e3c'), cC = new THREE.Color('#9cc25a'), tmp = new THREE.Color();
    for (let i = 0; i < p2.count; i += 3) {
      const x = (p2.getX(i) + p2.getX(i + 1) + p2.getX(i + 2)) / 3, z = (p2.getZ(i) + p2.getZ(i + 1) + p2.getZ(i + 2)) / 3, y = p2.getY(i);
      const r = hash(Math.floor(x / 9), Math.floor(z / 9));
      tmp.copy(cA).lerp(cB, r * 0.7).lerp(cC, Math.max(0, noise(x * 3, z * 3)) * 0.5);
      if (y > 30) tmp.lerp(new THREE.Color('#8a9a7a'), sstep(30, 60, y));
      for (let k = 0; k < 3; k++) { col[(i + k) * 3] = tmp.r; col[(i + k) * 3 + 1] = tmp.g; col[(i + k) * 3 + 2] = tmp.b; }
    }
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const ground = new THREE.Mesh(ng, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    ground.receiveShadow = true; ground.name = 'ground';
    world.add(ground);
  }

  /* ---- road ---- */
  {
    const N = roadSamples.length, w = 3.6;
    const pos = [], idx = [];
    const tang = new THREE.Vector3(), side = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const p = roadSamples[i]; road.getTangentAt(i / (N - 1), tang); side.set(-tang.z, 0, tang.x).normalize();
      pos.push(p.x + side.x * w, 0.03, p.z + side.z * w, p.x - side.x * w, 0.03, p.z - side.z * w);
      if (i < N - 1) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: '#4a4d55' })); m.receiveShadow = true; world.add(m);
    // verge + dashes
    const dashes = [], edges = [];
    const quad = (arr, a, b, half, y) => {
      road.getTangentAt(a, tang); const pa = road.getPointAt(a); side.set(-tang.z, 0, tang.x).normalize();
      const pb = road.getPointAt(b);
      const s1 = side.clone();
      arr.push([pa.x + s1.x * half, y, pa.z + s1.z * half], [pa.x - s1.x * half, y, pa.z - s1.z * half], [pb.x + s1.x * half, y, pb.z + s1.z * half], [pb.x - s1.x * half, y, pb.z - s1.z * half]);
    };
    const L = road.getLength();
    for (let d = 2; d < L - 3; d += 6) quad(dashes, d / L, (d + 3) / L, 0.12, 0.045);
    const mk = (arr, color) => {
      const p = [], ix = [];
      arr.forEach((v, i) => p.push(...v));
      for (let i = 0; i < arr.length; i += 4) ix.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
      const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g2.setIndex(ix); g2.computeVertexNormals();
      const mm = new THREE.Mesh(g2, new THREE.MeshLambertMaterial({ color })); mm.receiveShadow = true; world.add(mm);
    };
    mk(dashes, '#f4d35e');
    for (const s of [1, -1]) {
      const strip = [];
      for (let d = 0; d < L - 1; d += 1.5) {
        const a = d / L, b = Math.min(1, (d + 1.5) / L);
        road.getTangentAt(a, tang); side.set(-tang.z, 0, tang.x).normalize();
        const pa = road.getPointAt(a), pb = road.getPointAt(b);
        road.getTangentAt(b, tang); const sb = new THREE.Vector3(-tang.z, 0, tang.x).normalize();
        const o = s * (w - 0.25), o2 = s * (w - 0.1);
        strip.push([pa.x + side.x * o, 0.045, pa.z + side.z * o], [pa.x + side.x * o2, 0.045, pa.z + side.z * o2], [pb.x + sb.x * o, 0.045, pb.z + sb.z * o], [pb.x + sb.x * o2, 0.045, pb.z + sb.z * o2]);
      }
      mk(strip, '#f2f2ea');
    }
  }

  /* ---- car park + pen (asphalt) ---- */
  const asphalt = new THREE.MeshLambertMaterial({ color: '#555962' });
  const park = new THREE.Mesh(new THREE.BoxGeometry(30, 0.06, 18), asphalt); park.position.set(0, 0.0, 14); park.receiveShadow = true; world.add(park);
  for (let i = 0; i < 8; i++) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 4.2), new THREE.MeshLambertMaterial({ color: '#efefe6' }));
    l.position.set(-13 + i * 3.6, 0.04, 19.5); world.add(l);
  }
  const pen = new THREE.Mesh(new THREE.BoxGeometry(22, 0.06, 14), new THREE.MeshLambertMaterial({ color: '#b39a6c' }));
  pen.position.set(0, 0, 282); pen.receiveShadow = true; world.add(pen);

  /* ---- school ---- */
  {
    const school = bakeStatic(getModel('M_school'));
    world.add(school);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.7, 0.8), new THREE.MeshLambertMaterial({ map: textTexture('OAKRIDGE HIGH SCHOOL', { w: 1024, h: 144, color: '#2f5d8a', size: 96 }), transparent: true }));
    sign.position.set(0, 4.4, 5.135); world.add(sign);
    colliders.push({ box: [-12.5, 12.5, -5.5, 5.5] });
    // other parked cars & bins
    const parkedCols = ['#4f86c6', '#e6e1d3', '#c0473f', '#5aa469'];
    [-13, -9.4, -2.2, 12.2].forEach((x, i) => {
      const c = uniqueMaterials(getModel('M_car'));
      c.traverse((o) => { if (o.isMesh && o.material.name === 'car_body') o.material.color.set(parkedCols[i]); });
      const b = bakeStatic(c); b.position.set(x, 0, 19.6); b.rotation.y = Math.PI; world.add(b);
      colliders.push({ x, z: 19.6, r: 1.6 }, { x, z: 18.2, r: 1.3 }, { x, z: 21, r: 1.3 });
    });
  }

  /* ---- field fence ---- */
  {
    const mats = [];
    const seg = 3.1, x0 = FIELD.cx - FIELD.hx, x1 = FIELD.cx + FIELD.hx, z0 = FIELD.cz - FIELD.hz, z1 = FIELD.cz + FIELD.hz;
    const add = (x, z, ry) => { const m = new THREE.Matrix4().makeRotationY(ry); m.setPosition(x, 0, z); mats.push(m); };
    for (let x = x0 + seg / 2; x < x1; x += seg) { if (Math.abs(x - GATE.x) > 3.5) add(x, z0, 0); add(x, z1, 0); }
    for (let z = z0 + seg / 2; z < z1; z += seg) { add(x0, z, Math.PI / 2); add(x1, z, Math.PI / 2); }
    world.add(instanceModel('M_fence', mats));
    const gp = getModel('M_signpost'); gp.position.set(4.5, 0, 286); gp.rotation.y = Math.PI; world.add(gp);
    const signT = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.42), new THREE.MeshLambertMaterial({ map: textTexture('THE FIELD', { w: 512, h: 160, color: '#5b3a1e', size: 110 }), transparent: true }));
    signT.position.set(0.3, 1.55, 0.116); gp.add(signT);
  }
  /* field soil under the tall grass */
  {
    const soil = new THREE.Mesh(new THREE.PlaneGeometry(GRASS_AREA.x1 - GRASS_AREA.x0 + 1, GRASS_AREA.z1 - GRASS_AREA.z0 + 1), new THREE.MeshLambertMaterial({ color: '#7d8f45' }));
    soil.rotation.x = -Math.PI / 2; soil.position.set(0, 0.012, (GRASS_AREA.z0 + GRASS_AREA.z1) / 2); soil.receiveShadow = true; world.add(soil);
    const path = new THREE.Mesh(new THREE.PlaneGeometry(76, 10.5), new THREE.MeshLambertMaterial({ color: '#c2a978' }));
    path.rotation.x = -Math.PI / 2; path.position.set(0, 0.014, 296.5); path.receiveShadow = true; world.add(path);
  }

  /* ---- shop + sell cart ---- */
  {
    const shop = getModel('M_shop'); shop.position.copy(SHOP_POS); shop.rotation.y = Math.PI; world.add(shop);
    const sT = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.5), new THREE.MeshLambertMaterial({ map: textTexture('SHOP', { w: 512, h: 128, color: '#b8452f', size: 110 }), transparent: true }));
    sT.position.set(0, 3.35, 0.665); shop.add(sT);
    colliders.push({ box: [SHOP_POS.x - 1.7, SHOP_POS.x + 1.7, SHOP_POS.z - 0.7, SHOP_POS.z + 0.7] });
    const cart = getModel('M_sellcart'); cart.position.copy(SELL_POS); cart.rotation.y = Math.PI; world.add(cart);
    const cT = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.45), new THREE.MeshLambertMaterial({ map: textTexture('SELL', { w: 256, h: 128, color: '#1f6b34', size: 96 }), transparent: true }));
    cT.position.set(0, 1.9, 0.785); cart.add(cT);
    colliders.push({ box: [SELL_POS.x - 2.3, SELL_POS.x + 1.2, SELL_POS.z - 0.9, SELL_POS.z + 0.9] });
  }

  /* ---- vegetation ---- */
  {
    const rnd = mulberry(7);
    const trees = [], pines = [], bushes = [], rocks = [], flowers = [];
    const place = (arr, n, minR, maxR, clear, scaleR, collR) => {
      let tries = 0;
      while (arr.length < n && tries++ < n * 30) {
        const a = rnd() * Math.PI * 2, r = minR + rnd() * (maxR - minR);
        const x = Math.cos(a) * r, z = 150 + Math.sin(a) * r * 1.1;
        if (isFlatZone(x, z, clear)) continue;
        const s = scaleR[0] + rnd() * (scaleR[1] - scaleR[0]);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x, heightAt(x, z) - 0.05, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28), new THREE.Vector3(s, s * (0.9 + rnd() * 0.25), s));
        arr.push(m);
        if (collR && Math.hypot(x, z - 150) < 330) colliders.push({ x, z, r: collR * s });
      }
    };
    place(trees, 230, 15, 520, 3, [0.9, 1.6], 0.55);
    place(pines, 160, 40, 620, 3, [1.1, 2.2], 0.5);
    place(bushes, 140, 12, 400, 1.5, [0.7, 1.4], 0.6);
    place(rocks, 70, 12, 450, 1.5, [0.6, 1.8], 0.8);
    place(flowers, 420, 6, 260, 0.5, [0.8, 1.3], 0);
    // flowers inside the field too, between grass
    for (let i = 0; i < 160; i++) {
      const x = GRASS_AREA.x0 + rnd() * (GRASS_AREA.x1 - GRASS_AREA.x0), z = GRASS_AREA.z0 + rnd() * (GRASS_AREA.z1 - GRASS_AREA.z0);
      flowers.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(1, 1.4, 1)));
    }
    world.add(instanceModel('M_tree', trees), instanceModel('M_pine', pines), instanceModel('M_bush', bushes), instanceModel('M_rock', rocks), instanceModel('M_flower', flowers, { cast: false }));
    // a few trees in front of the school for framing
    const extra = [[-18, 2], [18, 3], [-20, 12], [20, 15], [-24, 30], [26, 40]].map(([x, z]) => new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(1.3, 1.3, 1.3)));
    extra.forEach((m) => { const p = new THREE.Vector3().setFromMatrixPosition(m); colliders.push({ x: p.x, z: p.z, r: 0.7 }); });
    world.add(instanceModel('M_tree', extra));
  }

  /* ---- clouds ---- */
  const clouds = new THREE.Group();
  {
    const rnd = mulberry(3);
    const cg = new THREE.IcosahedronGeometry(1, 1);
    const cm = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true, emissive: '#f4ecdf', emissiveIntensity: 0.25 });
    for (let i = 0; i < 34; i++) {
      const c = new THREE.Group();
      const n = 3 + Math.floor(rnd() * 4);
      for (let k = 0; k < n; k++) {
        const m = new THREE.Mesh(cg, cm);
        const s = 6 + rnd() * 9;
        m.scale.set(s * 1.4, s * 0.75, s);
        m.position.set((k - n / 2) * 9 + rnd() * 4, rnd() * 4, rnd() * 8);
        c.add(m);
      }
      c.position.set((rnd() - 0.5) * 1400, 110 + rnd() * 90, 150 + (rnd() - 0.5) * 1400);
      c.userData.v = 1.5 + rnd() * 2;
      clouds.add(c);
    }
    world.add(clouds);
  }

  /* ---- moon ---- */
  const moon = uniqueMaterials(getModel('M_moon'));
  moon.scale.setScalar(MOON_R);
  moon.position.copy(MOON_POS);
  moon.traverse((o) => { if (o.isMesh) { o.material.fog = false; o.material.emissive = new THREE.Color('#bdb9a8'); o.material.emissiveIntensity = 0.35; o.castShadow = false; o.receiveShadow = false; } });
  world.add(moon);

  world.userData = { clouds, moon };
  return world;
}

export function updateOutdoor(world, dt) {
  for (const c of world.userData.clouds.children) {
    c.position.x += c.userData.v * dt;
    if (c.position.x > 720) c.position.x = -720;
  }
}

export function mulberry(a) {
  return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** push a circle (x,z,r) out of colliders; returns true if hit */
export function collide(p, r) {
  let hit = false;
  for (const c of colliders) {
    if (c.box) {
      const [x0, x1, z0, z1] = c.box;
      const cx = Math.max(x0, Math.min(x1, p.x)), cz = Math.max(z0, Math.min(z1, p.z));
      const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
      if (d < r) {
        hit = true;
        if (d > 1e-4) { p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r; }
        else { p.z = z1 + r; }
      }
    } else {
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), rr = r + c.r;
      if (d < rr && d > 1e-4) { p.x = c.x + (dx / d) * rr; p.z = c.z + (dz / d) * rr; hit = true; }
    }
  }
  return hit;
}
