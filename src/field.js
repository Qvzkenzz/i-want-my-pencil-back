import * as THREE from 'three';
import { getModel, vertexColorGeometry, Char, findClipTime } from './models.js';
import { sitDown } from './classroom.js';
import { camera, input, audio, placeSun, clamp, damp, dampAngle, lerp, sstep, isTouch, save, writeSave } from './core.js';
import { GRASS_AREA, SHOP_POS, SELL_POS, GATE, collide } from './outdoor.js';
import { Bits } from './fx.js';
import { ui } from './ui.js';

/* ================= tall grass (instanced, wind + player push, pluckable) ================= */
export class GrassField {
  constructor(parent) {
    const geo = vertexColorGeometry('M_grass');
    geo.scale(1.9, 1.1, 1.9);
    this.uTime = { value: 0 };
    this.uPlayer = { value: new THREE.Vector3(0, -99, 0) };
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.uTime; s.uniforms.uPlayer = this.uPlayer;
      s.vertexShader = 'uniform float uTime; uniform vec3 uPlayer;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float hgt = max(position.y, 0.0);
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float w = sin(uTime*1.6 + ip.x*0.31 + ip.z*0.17)*0.55 + sin(uTime*2.7 + ip.x*0.9 - ip.z*0.4)*0.22;
        vec3 wl = transpose(mat3(instanceMatrix)) * vec3(1.0, 0.0, 0.35);
        transformed.xz += normalize(wl.xz) * w * 0.085 * hgt;
        vec2 dp = ip.xz - uPlayer.xz; float dd = length(dp);
        float push = (1.0 - smoothstep(0.25, 1.35, dd)) * 0.5 * hgt;
        vec3 pl = transpose(mat3(instanceMatrix)) * vec3(dp.x, 0.0, dp.y);
        if (dd > 0.001 && push > 0.0) { transformed.xz += normalize(pl.xz) * push; transformed.y -= push*0.35; }
      `);
    };
    const A = GRASS_AREA, sp = 0.82;
    this.sp = sp; this.nx = Math.floor((A.x1 - A.x0) / sp) + 1; this.nz = Math.floor((A.z1 - A.z0) / sp) + 1;
    const n = this.nx * this.nz;
    this.count = n;
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    this.px = new Float32Array(n); this.pz = new Float32Array(n);
    this.alive = new Uint8Array(n).fill(1);
    const d = new THREE.Object3D(), col = new THREE.Color();
    let i = 0;
    for (let j = 0; j < this.nz; j++) for (let k = 0; k < this.nx; k++, i++) {
      const x = A.x0 + k * sp + (Math.random() - 0.5) * sp * 0.8, z = A.z0 + j * sp + (Math.random() - 0.5) * sp * 0.8;
      this.px[i] = x; this.pz[i] = z;
      d.position.set(x, 0, z); d.rotation.set(0, Math.random() * 6.28, 0);
      const s = 0.85 + Math.random() * 0.35; d.scale.set(s, s * (0.85 + Math.random() * 0.5), s);
      d.updateMatrix(); this.mesh.setMatrixAt(i, d.matrix);
      col.setHSL(0.2 + Math.random() * 0.07, 0.35 + Math.random() * 0.2, 0.5 + Math.random() * 0.14);
      this.mesh.setColorAt(i, col);
    }
    this.base = new Float32Array(this.mesh.instanceMatrix.array);
    this.mesh.computeBoundingSphere();
    parent.add(this.mesh);
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
  }
  /** pluck tufts within r of (x,z), at most max. returns list of {x,z} */
  pluck(x, z, r, max) {
    const out = [];
    if (max <= 0) return out;
    const A = this.GRASS || GRASS_AREA;
    const k0 = Math.max(0, Math.floor((x - r - A.x0) / this.sp) - 1), k1 = Math.min(this.nx - 1, Math.ceil((x + r - A.x0) / this.sp) + 1);
    const j0 = Math.max(0, Math.floor((z - r - A.z0) / this.sp) - 1), j1 = Math.min(this.nz - 1, Math.ceil((z + r - A.z0) / this.sp) + 1);
    const im = this.mesh.instanceMatrix;
    const cand = [];
    for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) {
      const i = j * this.nx + k;
      if (!this.alive[i]) continue;
      const d = Math.hypot(this.px[i] - x, this.pz[i] - z);
      if (d <= r) cand.push([d, i]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    if (cand.length) im.clearUpdateRanges?.();
    for (const [, i] of cand) {
      if (out.length >= max) break;
      this.alive[i] = 0;
      this.mesh.setMatrixAt(i, this.zero);
      im.addUpdateRange?.(i * 16, 16);
      out.push({ x: this.px[i], z: this.pz[i] });
    }
    if (out.length) im.needsUpdate = true;
    return out;
  }
  keepClear(x, z, r) { (this.perm = this.perm || []).push([x, z, r]); this.pluck(x, z, r, 999); }
  regrow() {
    this.alive.fill(1);
    this.mesh.instanceMatrix.array.set(this.base);
    this.mesh.instanceMatrix.clearUpdateRanges?.();
    this.mesh.instanceMatrix.needsUpdate = true;
    for (const [x, z, r] of this.perm || []) this.pluck(x, z, r, 999);
  }
  remaining() { let n = 0; for (let i = 0; i < this.count; i++) n += this.alive[i]; return n; }
}

/* ================= upgrades ================= */
export const UPGRADES = [
  { id: 'gloves', name: 'Garden Gloves', desc: 'Grab bigger clumps of grass', price: 15, icon: '🧤', img: 'gloves' },
  { id: 'bag1', name: 'Big Backpack', desc: 'Carry 60 grass', price: 30, icon: '🎒', img: 'backpack' },
  { id: 'shoes', name: 'Speedy Sneakers', desc: 'Run 45% faster', price: 45, icon: '👟', img: 'sneakers' },
  { id: 'rake', name: 'Garden Rake', desc: 'Rake up huge patches at once', price: 90, icon: '🪏', img: 'rake' },
  { id: 'detector', name: 'Metal Detector', desc: 'Beeps faster near your pencil', price: 140, icon: '📡', img: 'detector' },
  { id: 'bag2', name: 'Huge Sack', desc: 'Carry 200 grass', price: 180, icon: '🧺', req: 'bag1', img: 'sack' },
  { id: 'fert', name: 'Premium Grass Deal', desc: 'Sell every grass for 2× coins', price: 260, icon: '💎', img: 'deal' },
  { id: 'mower', name: 'Lawn Mower', desc: 'Mow grass just by walking', price: 450, icon: '🚜', img: 'mower' },
  { id: 'bag3', name: 'Wheelbarrow', desc: 'Carry 600 grass', price: 600, icon: '🛒', req: 'bag2', img: 'wheelbarrow' },
];
export const capacity = () => (save.owned.bag3 ? 600 : save.owned.bag2 ? 200 : save.owned.bag1 ? 60 : 20);

/* ================= field gameplay ================= */
export function createField(ctx) {
  const { outdoor, grass } = ctx;
  const rig = new Char('student');
  const player = rig.root;
  outdoor.add(player);
  player.position.set(GATE.x, 0, GATE.z + 3);
  let yaw = 0, speed = 0, camYaw = 0, camPitch = 0.6, camDist = 7.6;
  input.camSplit = true; input.consumeLook();
  const vel = new THREE.Vector3();
  // clip timing measured from the Rodin animations
  if (!createField.pickT) {
    createField.pickT = findClipTime(rig, 'pick', (ch) => -ch.worldOf('Head').y, 80);
    createField.walkNat = 1.845 * rig.s / rig.duration('walk');
  }
  const pickT = createField.pickT, walkNat = createField.walkNat;
  rig.play('idle', { fade: 0 });

  // ---- gear (Hyper3D models) mounted on the rig in its bind pose, then carried by the animation ----
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const Q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
  const spine = rig.bindPos('Spine2');
  const backpack = rig.attach(getModel('M_backpack'), 'Spine2', V(0, spine.y - 0.3, spine.z - 0.17), Q(0, Math.PI, 0));
  const sack = rig.attach(getModel('M_sack'), 'Spine2', V(0, spine.y - 0.38, spine.z - 0.24), Q(0.12, 0, 0));
  const handR = rig.bindPos('RightHand'), handL = rig.bindPos('LeftHand');
  // a held tool: tool origin is its foot; `grip` = fraction up the shaft where the hand holds it
  const holdTool = (name, bone, hand, tilt, side, grip, h) => {
    const q = Q(-tilt, 0, side);
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    return rig.attach(getModel(name), bone, hand.clone().addScaledVector(axis, -grip * h), q);
  };
  const rake = holdTool('M_rake', 'RightHand', handR, 0.55, -0.08, 0.6, 1.45);
  const det = holdTool('M_detector', 'LeftHand', handL, 0.7, 0.08, 0.86, 1.05);
  const mower = getModel('M_mower'); player.add(mower);
  const barrow = getModel('M_wheelbarrow'); player.add(barrow); barrow.position.set(0, 0, 0.95);
  const mowerSeat = (() => {
    mower.updateMatrixWorld(true);
    for (const z of [-0.2, -0.3, -0.1, -0.4, 0]) {
      const hit = new THREE.Raycaster(V(0, 4, z), V(0, -1, 0)).intersectObject(mower, true)[0];
      if (hit && hit.point.y > 0.3) return { y: hit.point.y, z };
    }
    return { y: 0.55, z: -0.25 };
  })();
  const pencil = getModel('M_pencil'); outdoor.add(pencil); pencil.visible = false;
  const pencilPos = new THREE.Vector3(save.pencil.x, 0.02, save.pencil.z);
  pencil.position.copy(pencilPos); pencil.rotation.set(Math.PI / 2, 0, 0.7);
  // coins that pop out of the sell cart
  const coins = [];
  for (let i = 0; i < 10; i++) { const c = getModel('M_coin'); c.visible = false; outdoor.add(c); coins.push({ m: c, t: 9, v: new THREE.Vector3() }); }
  const popCoins = () => {
    for (const c of coins) {
      c.t = 0; c.m.visible = true;
      c.m.position.set(SELL_POS.x + (Math.random() - 0.5), 1.6, SELL_POS.z - 0.6);
      c.v.set((Math.random() - 0.5) * 3, 3.5 + Math.random() * 2.5, -1 - Math.random() * 2);
    }
  };

  const bits = new Bits(outdoor, 320);
  // flying tufts into the sack
  const tuftGeo = grass.mesh.geometry;
  const flyMesh = new THREE.InstancedMesh(tuftGeo, grass.mesh.material, 60); flyMesh.count = 0; flyMesh.frustumCulled = false; outdoor.add(flyMesh);
  const flying = [];
  const dmy = new THREE.Object3D();

  let bag = save.bag || 0, cooldown = 0, pluckAnim = 0, mowTimer = 0, beepTimer = 0, sellLock = false, shopLock = false;
  let state = 'play', foundT = 0, playT = save.playTime || 0, plucked = 0;
  const camPos = new THREE.Vector3(), look = new THREE.Vector3();

  let container = sack;
  function refreshGear() {
    const mow = !!save.owned.mower;
    rake.visible = !!save.owned.rake && !mow;
    det.visible = !!save.owned.detector && !mow;
    mower.visible = mow;
    barrow.visible = !!save.owned.bag3 && !mow;
    sack.visible = !!save.owned.bag2 && !save.owned.bag3;
    backpack.visible = !save.owned.bag2 && !save.owned.bag3;
    container = barrow.visible ? barrow : sack.visible ? sack : backpack;
    if (mow) { sitDown(rig, 'fidget', mowerSeat.y); rig.model.position.z = mowerSeat.z; rig.play('fidget', { fade: 0.2, speed: 0.4 }); }
    else { rig.model.position.set(0, 0, 0); }
    ui.setBag(bag, capacity()); ui.setCoins(save.coins); ui.detector(!!save.owned.detector);
  }
  refreshGear();

  ui.hud('field');
  ui.objective('Find your pencil! It’s hiding somewhere in the long grass.');
  ui.hint(isTouch ? 'Left side: drag to walk · Right side: drag to look around · Tap to pluck · Hold to keep plucking' : 'WASD to walk · Click or Space to pluck · Drag the mouse to look around · Scroll to zoom', 7);
  audio.loop('meadow', 0.3);
  audio.loop('music', 0.18, 1, true);
  camera.position.set(player.position.x, 7, player.position.z - 8);

  function reachRadius() {
    if (save.owned.rake) return { reach: 1.4, r: 1.7, cd: 0.45 };
    if (save.owned.gloves) return { reach: 0.75, r: 1.0, cd: 0.24 };
    return { reach: 0.65, r: 0.7, cd: 0.26 };
  }

  function doPluck(cx, cz, r, quiet = false) {
    const cap = capacity();
    if (bag >= cap) {
      if (!quiet) { ui.toast('Your bag is full! Sell your grass at the cart 💰'); audio.play('beep', { vol: 0.4, rate: 0.6 }); ui.bagPulse(); }
      return 0;
    }
    const got = grass.pluck(cx, cz, r, cap - bag);
    const hitPencil = Math.hypot(pencilPos.x - cx, pencilPos.z - cz) <= r + 0.25;
    if (got.length) {
      bag += got.length; plucked += got.length; save.totalPlucked = (save.totalPlucked || 0) + got.length;
      for (const g of got.slice(0, 6)) {
        bits.burst(new THREE.Vector3(g.x, 0.15, g.z), 5, { color: '#6cc24a', speed: 1.4, up: 2.6, size: 0.05, life: 0.9 });
        bits.burst(new THREE.Vector3(g.x, 0.05, g.z), 2, { color: '#7a5a38', speed: 0.8, up: 1.4, size: 0.035, life: 0.7 });
        if (flying.length < 60) flying.push({ from: new THREE.Vector3(g.x, 0.1, g.z), t: 0, r: Math.random() * 6 });
      }
      audio.play('pluck', { vol: 0.75, rate: 0.85 + Math.random() * 0.35 });
      ui.setBag(bag, cap);
      if (bag >= cap) ui.toast('Bag full! Head to the SELL cart 💰');
    }
    if (hitPencil) startFound();
    return got.length;
  }

  function startFound() {
    if (state !== 'play') return;
    state = 'found'; foundT = 0;
    pencil.visible = true;
    grass.pluck(pencilPos.x, pencilPos.z, 2.6, 9999); // the grass parts around the find so the celebration is visible
    audio.play('found', { vol: 1 });
    setTimeout(() => audio.play('yay', { vol: 1.1 }), 450);
    ui.subtitle('“I FOUND IT! I got my pencil back!”', 3);
    ui.hud('none');
    bits.burst(pencilPos.clone().setY(0.2), 40, { color: '#ffd54a', speed: 2.5, up: 4, size: 0.05, life: 1.6, gravity: 3 });
  }

  function update(dt) {
    grass.uTime.value += dt;
    playT += dt;
    // flying tufts -> sack
    const sackW = container.getWorldPosition(new THREE.Vector3()); sackW.y += 0.3;
    for (const c of coins) {
      if (c.t > 2) { c.m.visible = false; continue; }
      c.t += dt; c.v.y -= 9.81 * dt; c.m.position.addScaledVector(c.v, dt);
      if (c.m.position.y < 0.1) { c.m.position.y = 0.1; c.v.set(c.v.x * 0.5, Math.abs(c.v.y) * 0.35, c.v.z * 0.5); }
      c.m.rotation.y += dt * 12; c.m.scale.setScalar(Math.min(1, (2 - c.t) * 3));
    }
    let fi = 0;
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i]; f.t += dt * 2.6;
      if (f.t >= 1) { flying.splice(i, 1); continue; }
    }
    for (const f of flying) {
      const k = f.t;
      dmy.position.lerpVectors(f.from, sackW, k); dmy.position.y += Math.sin(k * Math.PI) * 1.2;
      dmy.rotation.set(k * 6, f.r, k * 3); dmy.scale.setScalar(0.5 * (1 - k * 0.7));
      dmy.updateMatrix(); flyMesh.setMatrixAt(fi++, dmy.matrix);
    }
    flyMesh.count = fi; flyMesh.instanceMatrix.needsUpdate = true;
    bits.update(dt);

    if (state !== 'play') return updateFound(dt);

    // ---- movement ----
    if (input.keys.has('KeyQ')) camYaw += 1.8 * dt;
    if (input.keys.has('KeyE')) camYaw -= 1.8 * dt;
    // drag to orbit (mouse drag / right-half touch drag), wheel to zoom
    const lk = input.consumeLook();
    const sens = isTouch ? 0.0085 : 0.006;
    camYaw -= lk.x * sens;
    camPitch = clamp(camPitch + lk.y * sens * 0.8, 0.18, 1.25);
    camDist = clamp(camDist + lk.z * 0.6, 3.6, 13);
    const ax = input.axis();
    const fwd = new THREE.Vector3(Math.sin(camYaw), 0, Math.cos(camYaw));
    const right = new THREE.Vector3(-Math.cos(camYaw), 0, Math.sin(camYaw));
    const want = new THREE.Vector3().addScaledVector(fwd, -ax.y).addScaledVector(right, ax.x);
    const mag = Math.min(1, want.length());
    let maxV = 4.2 * (save.owned.shoes ? 1.45 : 1) * (save.owned.mower ? 0.85 : 1);
    if (pluckAnim > 0 && !save.owned.mower) maxV *= 0.35;
    want.normalize().multiplyScalar(maxV * mag);
    vel.x = damp(vel.x, want.x, 10, dt); vel.z = damp(vel.z, want.z, 10, dt);
    const p = player.position;
    p.x += vel.x * dt; p.z += vel.z * dt;
    const pp = { x: p.x, z: p.z }; collide(pp, 0.38); p.x = clamp(pp.x, -39, 39); p.z = clamp(pp.z, 291.2, 369);
    speed = Math.hypot(vel.x, vel.z);
    if (mag > 0.1) yaw = dampAngle(yaw, Math.atan2(want.x, want.z), 12, dt);
    player.rotation.y = yaw;
    grass.uPlayer.value.set(p.x, 0, p.z);

    // ---- plucking ----
    cooldown -= dt;
    const taps = input.consumeTaps();
    const R = reachRadius();
    if ((taps.length || input.action) && cooldown <= 0) {
      const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      doPluck(p.x + f.x * R.reach, p.z + f.z * R.reach, R.r);
      cooldown = R.cd;
      if (!save.owned.mower && pluckAnim < 0.12) { rig.play('pick', { fade: 0.12, at: Math.max(0, pickT - 0.55), speed: 2.0, restart: true, loop: false }); pluckAnim = 0.58; }
    }
    if (save.owned.mower && speed > 0.6) {
      mowTimer -= dt;
      if (mowTimer <= 0) { mowTimer = 0.07; const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)); doPluck(p.x + f.x * 1.0, p.z + f.z * 1.0, 0.95, true); }
      audio.loop('engine', 0.12, 2.1);
    } else if (save.owned.mower) audio.loop('engine', 0.06, 1.6);

    // ---- animation (Rodin clips) ----
    if (save.owned.mower) {
      rig.play('fidget', { speed: 0.4 + Math.min(1, speed) * 0.5 });
      mower.position.y = Math.abs(Math.sin(playT * 30)) * 0.012 * Math.min(1, speed);
      rig.model.position.y = rig.sitY + mower.position.y;
    } else if (pluckAnim > 0) {
      pluckAnim -= dt;
    } else if (speed > 2.3) rig.play('run', { fade: 0.2, speed: clamp(speed / (2.9 * rig.s * 1.5), 0.7, 1.5) });
    else if (speed > 0.15) rig.play('walk', { fade: 0.2, speed: clamp(speed / walkNat, 0.5, 1.7) });
    else rig.play('idle', { fade: 0.3 });
    rig.headPitch = det.visible && !save.owned.mower ? 0.15 : 0;
    rig.update(dt);
    if (barrow.visible) barrow.rotation.x = -0.12 - Math.abs(Math.sin(playT * 9)) * 0.02 * Math.min(1, speed);
    const fill = bag / capacity();
    sack.scale.setScalar(0.75 + fill * 0.6); backpack.scale.setScalar(0.9 + fill * 0.25);

    // ---- sell / shop zones ----
    const sellPt = new THREE.Vector3(SELL_POS.x, 0, SELL_POS.z - 1.8), shopPt = new THREE.Vector3(SHOP_POS.x, 0, SHOP_POS.z - 1.8);
    const dSell = Math.hypot(p.x - sellPt.x, p.z - sellPt.z), dShop = Math.hypot(p.x - shopPt.x, p.z - shopPt.z);
    if (dSell < 2.4 && !sellLock) {
      sellLock = true;
      if (bag > 0) {
        const mult = save.owned.fert ? 2 : 1, earned = bag * mult;
        save.coins += earned; bag = 0;
        audio.play('cash', { vol: 1 });
        ui.coinBurst(earned); ui.setCoins(save.coins); ui.setBag(0, capacity());
        ui.toast(`Sold for ${earned} coins!`);
        bits.burst(new THREE.Vector3(SELL_POS.x, 1.6, SELL_POS.z - 0.6), 20, { color: '#ffcc33', speed: 2, up: 4, size: 0.06, life: 1.2 });
        popCoins();
        persist();
      } else ui.toast('Pluck some grass first, then sell it here!');
    } else if (dSell > 3.2) sellLock = false;
    if (dShop < 2.4 && !shopLock) { shopLock = true; ui.openShop(buy); }
    else if (dShop > 3.4 && shopLock) { shopLock = false; ui.closeShop(); }

    // ---- metal detector ----
    if (save.owned.detector) {
      const d = Math.hypot(p.x - pencilPos.x, p.z - pencilPos.z);
      const sig = clamp(1 - d / 55, 0, 1);
      ui.detectorLevel(sig);
      beepTimer -= dt;
      if (beepTimer <= 0) {
        beepTimer = 0.09 + (1 - sig) * 1.4;
        audio.play('beep', { vol: 0.25 + sig * 0.35, rate: 0.8 + sig * 0.8 });
      }
    }

    // ---- camera ----
    const dist = Math.cos(camPitch) * camDist, h = 0.9 + Math.sin(camPitch) * camDist;
    camPos.set(p.x - Math.sin(camYaw) * dist, h, p.z - Math.cos(camYaw) * dist);
    camera.position.x = damp(camera.position.x, camPos.x, 5, dt);
    camera.position.y = damp(camera.position.y, camPos.y, 5, dt);
    camera.position.z = damp(camera.position.z, camPos.z, 5, dt);
    look.set(p.x + Math.sin(camYaw) * 1.6, 0.8, p.z + Math.cos(camYaw) * 1.6);
    camera.lookAt(look);
    placeSun(p, 22);
    if (Math.random() < dt / 5) persist();
  }

  function buy(id) {
    const u = UPGRADES.find((x) => x.id === id);
    if (!u || save.owned[id] || (u.req && !save.owned[u.req])) return false;
    if (save.coins < u.price) { audio.play('beep', { vol: 0.4, rate: 0.5 }); ui.toast('Not enough coins yet — pluck more grass!'); return false; }
    save.coins -= u.price; save.owned[id] = true;
    audio.play('buy', { vol: 1 });
    ui.toast(`${u.icon} ${u.name} unlocked!`);
    refreshGear(); persist();
    return true;
  }

  const orbit = new THREE.Vector3();
  function updateFound(dt) {
    foundT += dt;
    const k = sstep(0, 1.1, foundT);
    pencil.position.set(pencilPos.x, lerp(0.02, 1.35, k) + Math.sin(foundT * 3) * 0.04 * k, pencilPos.z);
    pencil.scale.setScalar(lerp(1, 2.2, k));
    pencil.rotation.set(lerp(Math.PI / 2, 0.25, k), foundT * 3.5, 0);
    if (Math.random() < dt * 14) bits.burst(pencil.position.clone(), 2, { color: '#fff0a0', speed: 0.8, up: 1.2, size: 0.03, life: 0.9, gravity: 1 });
    // player cheers, facing pencil
    const p = player.position;
    const d = new THREE.Vector3().subVectors(pencilPos, p); d.y = 0;
    if (save.owned.mower && foundT < 0.05) { mower.visible = false; rig.model.position.set(0, 0, 0); }
    const dl = d.length();
    if (dl > 1.2) { p.addScaledVector(d.normalize(), Math.min(2.5 * dt, dl - 1.2)); rig.play('walk', { fade: 0.2, speed: 2.5 / walkNat }); }
    else rig.play('jump', { fade: 0.25 });
    rig.headPitch = 0;
    rig.update(dt);
    player.rotation.y = dampAngle(player.rotation.y, Math.atan2(pencilPos.x - p.x, pencilPos.z - p.z), 8, dt);
    const a = foundT * 0.5 + 0.5;
    const mid = new THREE.Vector3().lerpVectors(pencilPos, p, 0.4);
    orbit.set(mid.x + Math.sin(a) * 3.4, 1.75, mid.z - Math.cos(a) * 3.4);
    camera.position.lerp(orbit, 1 - Math.exp(-3 * dt));
    look.lerp(new THREE.Vector3(mid.x, 1.0, mid.z), 1 - Math.exp(-5 * dt));
    camera.lookAt(look);
    if (foundT > 4.2 && state === 'found') {
      state = 'end';
      const bonus = 100;
      save.coins += bonus; save.wins = (save.wins || 0) + 1;
      const time = playT;
      if (!save.bestTime || time < save.bestTime) save.bestTime = time;
      save.bag = 0; save.playTime = 0;
      writeSave();
      return { result: 'won', time, plucked, bonus };
    }
  }

  function persist() { save.bag = bag; save.playTime = playT; save.stage = 'field'; writeSave(); }

  return {
    update,
    get state() { return state; },
    get debug() { return { p: player.position.toArray().map((v) => +v.toFixed(2)), pencil: pencilPos.toArray().map((v) => +v.toFixed(2)), state, foundT: +foundT.toFixed(2) }; },
    persist,
    dispose() {
      persist();
      player.removeFromParent(); pencil.removeFromParent(); coins.forEach((c) => c.m.removeFromParent()); flyMesh.removeFromParent(); bits.mesh.removeFromParent();
      audio.stopLoop('engine'); audio.stopLoop('music');
      ui.closeShop(); ui.detector(false); input.camSplit = false;
    },
  };
}
