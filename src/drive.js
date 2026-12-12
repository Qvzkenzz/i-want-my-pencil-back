import * as THREE from 'three';
import { getModel, Rig } from './models.js';
import { camera, input, audio, placeSun, clamp, damp, dampAngle, lerp, isTouch } from './core.js';
import { CAR_START, GATE, PARK_SPOT, distToRoad, collide, heightAt } from './outdoor.js';
import { ui } from './ui.js';

export function createCar() {
  const model = getModel('M_car');
  const root = new THREE.Group();
  const body = new THREE.Group();
  const wheels = {};
  for (const n of ['FL', 'FR', 'RL', 'RR']) wheels[n] = model.getObjectByName('car_wheel_' + n);
  [...model.children].forEach((ch) => { if (!ch.name.startsWith('car_wheel_')) body.add(ch); });
  for (const w of Object.values(wheels)) { w.rotation.order = 'YXZ'; root.add(w); }
  root.add(body);
  // driver (UK: right-hand seat = -X when facing +Z)
  const driver = new Rig('student');
  driver.model.scale.setScalar(0.92);
  driver.sit(0.62);
  driver.r('armL', -1.2, 0, 0.1); driver.r('armR', -1.2, 0, -0.1); driver.r('forearmL', -0.4); driver.r('forearmR', -0.4);
  driver.root.position.set(-0.38, 0, 0.15);
  body.add(driver.root);
  return { root, body, wheels, driver };
}

export function createDrive(ctx) {
  const car = ctx.car;
  const st = { x: CAR_START.x, z: CAR_START.z, yaw: 0, v: 0, steer: 0, spin: 0, pitch: 0, roll: 0, susp: 0, suspV: 0, t: 0, arrived: -1 };
  car.root.position.set(st.x, 0, st.z); car.root.rotation.y = 0;
  car.root.visible = true;
  const camPos = new THREE.Vector3(st.x, 4, st.z - 8);
  const look = new THREE.Vector3();
  camera.position.copy(camPos);
  ui.hud('drive');
  ui.objective('Drive to the field!');
  ui.hint(isTouch ? 'Hold anywhere to drive · drag left/right to steer · drag down to brake' : 'W / ↑ drive · S / ↓ brake · A D / ← → steer', 6);
  audio.play('engine', { vol: 0.0 });
  audio.loop('engine', 0.35, 0.7);
  audio.loop('meadow', 0.18);
  const fwd = new THREE.Vector3();
  const WB = 2.35, VMAX = 21, R = 0.36;

  function update(dt) {
    st.t += dt;
    // ---- input ----
    const k = input.keys;
    let thr = 0, steerIn = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) thr += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) thr -= 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) steerIn += 1;
    if (k.has('KeyD') || k.has('ArrowRight')) steerIn -= 1;
    if (input.joy.active || input.heldTouch) {
      steerIn += -input.joy.x * 1.2;
      thr = input.joy.y > 0.55 ? -1 : 1;
    }
    if (st.arrived >= 0) { thr = 0; steerIn = 0; }
    steerIn = clamp(steerIn, -1, 1);

    // ---- vehicle dynamics (bicycle model) ----
    const offroad = distToRoad(st.x, st.z) > 4.2 && !(Math.abs(st.x) < 16 && st.z < 24) && !(Math.abs(st.x) < 12 && st.z > 274);
    const maxSteer = 0.58 / (1 + Math.abs(st.v) / 14);
    st.steer = damp(st.steer, steerIn * maxSteer, 7, dt);
    let acc = 0;
    if (thr > 0) acc = st.v < -0.3 ? 12 : 7.5 * (1 - Math.max(0, st.v) / VMAX);
    else if (thr < 0) acc = st.v > 0.3 ? -13 : -4 * (1 + st.v / 6);
    const crr = offroad ? 2.6 : 0.45, cd = 0.0042;
    const resist = -Math.sign(st.v) * (crr + cd * st.v * st.v) - (thr === 0 ? Math.sign(st.v) * 0.8 : 0);
    const vOld = st.v;
    st.v += (acc + resist) * dt;
    if (thr === 0 && Math.sign(st.v) !== Math.sign(vOld)) st.v = 0;
    st.v = clamp(st.v, -6, VMAX);
    const yawRate = (st.v / WB) * Math.tan(st.steer);
    // grip limit: lateral accel max ~ 8 m/s^2
    const lat = yawRate * st.v;
    const grip = Math.abs(lat) > 8 ? 8 / Math.abs(lat) : 1;
    st.yaw += yawRate * grip * dt;
    fwd.set(Math.sin(st.yaw), 0, Math.cos(st.yaw));
    st.x += fwd.x * st.v * dt; st.z += fwd.z * st.v * dt;
    // collisions
    const p = { x: st.x, z: st.z };
    if (collide(p, 1.3)) {
      if (Math.abs(st.v) > 3) { audio.play('thud', { vol: clamp(Math.abs(st.v) / 15, 0.2, 1), rate: 0.7 }); ui.shake(); }
      st.v *= -0.25;
    }
    st.x = p.x; st.z = p.z;
    // keep in the valley
    const R0 = Math.hypot(st.x, st.z - 150);
    if (R0 > 300) { st.x *= 300 / R0; st.z = 150 + (st.z - 150) * 300 / R0; st.v *= 0.5; }

    // ---- suspension / body motion ----
    const ground = heightAt(st.x, st.z);
    const bump = offroad ? (Math.sin(st.x * 3.1) + Math.sin(st.z * 2.7)) * 0.025 * Math.min(1, Math.abs(st.v) / 5) : 0;
    st.suspV += (-(st.susp - bump) * 180 - st.suspV * 14) * dt; st.susp += st.suspV * dt;
    st.pitch = damp(st.pitch, clamp(-(acc + resist) * 0.006, -0.05, 0.05), 6, dt);
    st.roll = damp(st.roll, clamp(-lat * grip * 0.006, -0.06, 0.06), 6, dt);
    st.spin += (st.v / R) * dt;

    car.root.position.set(st.x, ground, st.z);
    car.root.rotation.y = st.yaw;
    car.body.position.y = st.susp;
    car.body.rotation.set(st.pitch, 0, st.roll);
    for (const [n, w] of Object.entries(car.wheels)) {
      w.rotation.x = st.spin;
      w.rotation.y = n[0] === 'F' ? st.steer : 0;
    }
    car.driver.r('armL', -1.2, 0, 0.1 + st.steer * 0.5); car.driver.r('armR', -1.2, 0, -0.1 + st.steer * 0.5);
    car.driver.r('head', 0, st.steer * 0.6, 0);

    // ---- audio ----
    audio.loop('engine', 0.28 + Math.abs(st.v) / VMAX * 0.25, 0.75 + Math.abs(st.v) / VMAX * 0.9 + (thr > 0 ? 0.08 : 0));

    // ---- camera ----
    const speedK = Math.abs(st.v) / VMAX;
    const back = 7.2 + speedK * 2.0;
    camPos.set(st.x - fwd.x * back, ground + 3.1 + speedK * 0.6, st.z - fwd.z * back);
    camera.position.x = damp(camera.position.x, camPos.x, 4.5, dt);
    camera.position.y = damp(camera.position.y, camPos.y, 3, dt);
    camera.position.z = damp(camera.position.z, camPos.z, 4.5, dt);
    look.set(st.x + fwd.x * 5, ground + 1.1, st.z + fwd.z * 5);
    camera.lookAt(look);
    placeSun(car.root.position, 25);

    // ---- navigation ----
    const dx = GATE.x - st.x, dz = GATE.z - 6 - st.z;
    const dist = Math.hypot(dx, dz);
    const rel = Math.atan2(dx, dz) - st.yaw;
    ui.navArrow(rel, dist);
    if (st.arrived < 0 && st.z > 272 && Math.abs(st.x) < 12) {
      st.arrived = st.t; ui.fade(1, 0.6);
    }
    if (st.arrived >= 0) {
      st.v *= Math.exp(-3 * dt);
      if (st.t - st.arrived > 0.8) return 'arrived';
    }
  }
  return {
    update,
    dispose() {
      audio.stopLoop('engine', 0.5);
      car.root.position.copy(PARK_SPOT); car.root.rotation.y = 0.4;
      car.body.rotation.set(0, 0, 0); car.body.position.y = 0;
      car.driver.root.visible = false;
      ui.navArrow(null);
    },
  };
}
