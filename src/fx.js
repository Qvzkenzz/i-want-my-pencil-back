import * as THREE from 'three';

/* ---------- glass shatter (rigid shards w/ gravity, spin, bounce) ---------- */
const glassMat = new THREE.MeshStandardMaterial({ color: '#d4eefa', transparent: true, opacity: 0.5, roughness: 0.05, metalness: 0.2, side: THREE.DoubleSide });
export function makePane(w, h) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glassMat);
  m.userData.w = w; m.userData.h = h;
  return m;
}

export class Shards {
  constructor(parent) { this.parent = parent; this.list = []; }
  /** pane: Mesh (PlaneGeometry, world-placed). impact: world point. push: world dir*speed */
  shatter(pane, impact, push, groundY = 0) {
    pane.updateMatrixWorld(true);
    const { w, h } = pane.userData;
    const inv = pane.matrixWorld.clone().invert();
    const ip = impact.clone().applyMatrix4(inv);
    const nx = 5, ny = 5, pts = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      let u = (i / nx - 0.5) * w, v = (j / ny - 0.5) * h;
      if (i > 0 && i < nx) u += (Math.random() - 0.5) * (w / nx) * 0.7;
      if (j > 0 && j < ny) v += (Math.random() - 0.5) * (h / ny) * 0.7;
      pts.push(new THREE.Vector2(u, v));
    }
    // pull grid toward impact a bit for radial look
    pts.forEach((p) => { const d = p.distanceTo(ip); const k = 0.25 * Math.exp(-d * 2.5); p.lerp(new THREE.Vector2(ip.x, ip.y), k); });
    const tris = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = pts[j * (nx + 1) + i], b = pts[j * (nx + 1) + i + 1], c = pts[(j + 1) * (nx + 1) + i], d = pts[(j + 1) * (nx + 1) + i + 1];
      tris.push([a, b, d], [a, d, c]);
    }
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(pane.matrixWorld);
    const pd = push.clone().normalize();
    for (const t of tris) {
      const cen = new THREE.Vector2().add(t[0]).add(t[1]).add(t[2]).multiplyScalar(1 / 3);
      const g = new THREE.BufferGeometry();
      const arr = new Float32Array([t[0].x - cen.x, t[0].y - cen.y, 0, t[1].x - cen.x, t[1].y - cen.y, 0, t[2].x - cen.x, t[2].y - cen.y, 0]);
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, glassMat);
      const wp = new THREE.Vector3(cen.x, cen.y, 0).applyMatrix4(pane.matrixWorld);
      m.position.copy(wp); m.quaternion.copy(pane.getWorldQuaternion(new THREE.Quaternion()));
      this.parent.add(m);
      const dist = cen.distanceTo(new THREE.Vector2(ip.x, ip.y));
      const sp = push.length() * (0.25 + 0.55 * Math.exp(-dist * 2.2)) * (0.6 + Math.random() * 0.6);
      const v = pd.clone().multiplyScalar(sp)
        .add(new THREE.Vector3((Math.random() - 0.5) * 1.6, Math.random() * 1.4, (Math.random() - 0.5) * 1.6))
        .addScaledVector(normal, (Math.random() - 0.3) * 0.6);
      if (Math.random() < 0.25) v.multiplyScalar(0.15); // some just drop
      const wv = new THREE.Vector3((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24);
      this.list.push({ m, v, w: wv, rest: false, groundY, life: 0 });
    }
    pane.visible = false;
  }
  update(dt) {
    const q = new THREE.Quaternion(), ax = new THREE.Vector3();
    for (const s of this.list) {
      if (s.rest) continue;
      s.life += dt;
      s.v.y -= 9.81 * dt;
      s.v.multiplyScalar(1 - 0.08 * dt);
      s.m.position.addScaledVector(s.v, dt);
      const wl = s.w.length();
      if (wl > 1e-3) { ax.copy(s.w).divideScalar(wl); q.setFromAxisAngle(ax, wl * dt); s.m.quaternion.premultiply(q); }
      if (s.m.position.y < s.groundY + 0.004) {
        s.m.position.y = s.groundY + 0.004;
        if (Math.abs(s.v.y) < 0.6) { s.rest = true; s.m.rotation.set(-Math.PI / 2, 0, Math.random() * 6); continue; }
        s.v.y *= -0.28; s.v.x *= 0.55; s.v.z *= 0.55; s.w.multiplyScalar(0.5);
      }
    }
  }
  clear() { for (const s of this.list) { s.m.geometry.dispose(); s.m.removeFromParent(); } this.list = []; }
}

/* ---------- simple particle bursts (grass bits, dust, sparkles) ---------- */
const partGeo = new THREE.TetrahedronGeometry(1, 0);
export class Bits {
  constructor(parent, max = 260) {
    this.parent = parent; this.list = [];
    this.mesh = new THREE.InstancedMesh(partGeo, new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = false;
    this.max = max; parent.add(this.mesh);
    this.col = new THREE.Color(); this.dummy = new THREE.Object3D();
  }
  burst(p, n, { color = '#6cc24a', speed = 3, up = 3, size = 0.05, life = 1.0, gravity = 9.8, spread = 1 } = {}) {
    for (let i = 0; i < n; i++) {
      if (this.list.length >= this.max) this.list.shift();
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
      this.list.push({
        p: p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.2 * spread, 0, (Math.random() - 0.5) * 0.2 * spread)),
        v: new THREE.Vector3(Math.cos(a) * s * spread, up * (0.5 + Math.random()), Math.sin(a) * s * spread),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), wr: (Math.random() - 0.5) * 18,
        size: size * (0.6 + Math.random() * 0.8), life, t: 0, g: gravity, color: new THREE.Color(color).offsetHSL((Math.random() - 0.5) * 0.04, 0, (Math.random() - 0.5) * 0.12),
      });
    }
  }
  update(dt) {
    let k = 0; const d = this.dummy;
    this.list = this.list.filter((b) => (b.t += dt) < b.life);
    for (const b of this.list) {
      b.v.y -= b.g * dt; b.v.multiplyScalar(1 - 1.5 * dt);
      b.p.addScaledVector(b.v, dt);
      if (b.p.y < 0.01) { b.p.y = 0.01; b.v.set(0, 0, 0); }
      b.r.x += b.wr * dt; b.r.y += b.wr * 0.7 * dt;
      const s = b.size * Math.min(1, (b.life - b.t) * 4);
      d.position.copy(b.p); d.rotation.copy(b.r); d.scale.setScalar(s); d.updateMatrix();
      this.mesh.setMatrixAt(k, d.matrix); this.mesh.setColorAt(k, b.color); k++;
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/* ---------- glowing trail (point sprites) ---------- */
export class Trail {
  constructor(parent, n = 90) {
    this.n = n; this.pts = [];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3); this.age = new Float32Array(n);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('age', new THREE.BufferAttribute(this.age, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { size: { value: 1.0 }, color: { value: new THREE.Color('#fff2c4') } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: `attribute float age; uniform float size; varying float vA;
        void main(){ vA = age; vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv;
          gl_PointSize = clamp(size*(1.0-age)*60.0/max(0.5,-mv.z), 1.5, 60.0); }`,
      fragmentShader: `uniform vec3 color; varying float vA;
        void main(){ vec2 c = gl_PointCoord-0.5; float d = length(c); if(d>0.5) discard;
          float a = (1.0-vA)*smoothstep(0.5,0.0,d); gl_FragColor = vec4(color*a, a); }`,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false;
    parent.add(this.points); this.points.visible = false;
  }
  reset() { this.pts = []; this.points.visible = true; }
  push(p) {
    this.pts.unshift(p.clone()); if (this.pts.length > this.n) this.pts.pop();
    for (let i = 0; i < this.n; i++) {
      const q = this.pts[Math.min(i, this.pts.length - 1)] || p;
      this.pos[i * 3] = q.x; this.pos[i * 3 + 1] = q.y; this.pos[i * 3 + 2] = q.z;
      this.age[i] = i < this.pts.length ? i / this.n : 1;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.age.needsUpdate = true;
  }
  hide() { this.points.visible = false; }
}
