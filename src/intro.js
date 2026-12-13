import * as THREE from 'three';
import { camera, audio, placeSun, hemi, sun, scene, setSpace, clamp, lerp, sstep, smooth, easeOutCubic, easeInOut, sunDir } from './core.js';
import { PLAYER_SEAT, TARGET_PANE_CENTER, animateMates } from './classroom.js';
import { findClipTime } from './models.js';
import { Shards, Bits, Trail, makePane } from './fx.js';
import { MOON_POS, MOON_R, SCHOOL_WINDOW, GRASS_AREA } from './outdoor.js';
import { ui } from './ui.js';

const G = 9.81;
const classSun = new THREE.Vector3(0.78, 0.5, 0.2).normalize();

/**
 * Intro cinematic: classroom -> throw -> shatter -> flight around the moon -> landing -> teacher.
 * returns an object with update(dt) -> 'done' when finished.
 */
export function createIntro(ctx) {
  const { cls, outdoor, landing } = ctx; // landing: Vector3 where pencil ends
  const c = cls;
  const P = c.player, T = c.teacher, pencil = c.pencil;
  const shards = new Shards(c.group);
  const outShards = new Shards(outdoor);
  const bits = new Bits(outdoor);
  const trail = new Trail(outdoor);
  const look = new THREE.Vector3();
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const fired = new Set();
  const once = (k, f) => { if (!fired.has(k)) { fired.add(k); f(); } };

  let phase = 'A', t = 0, timeScale = 1, tsTarget = 1;
  let shake = 0;
  // pencil physics state
  const pv = new THREE.Vector3(), pw = new THREE.Vector3();
  let pencilFree = false, impactT = -1;

  function enterClass() {
    c.group.visible = true; outdoor.visible = false;
    scene.fog.near = 40; scene.fog.far = 300;
    hemi.intensity = 1.45; sun.intensity = 3.2; hemi.groundColor.set('#cdb894');
    setSpace(0);
  }
  function enterOutdoor() {
    c.group.visible = false; outdoor.visible = true;
    hemi.intensity = 1.15; sun.intensity = 2.9; hemi.groundColor.set('#5e7a3c');
  }
  enterClass();
  placeSun(new THREE.Vector3(1, 0, 0), 9, classSun);
  audio.loop('classroom', 0.55);
  // the pencil is already gripped in the right hand (classroom.js). Find the release frame of the
  // Rodin throw clip: the moment the hand moves fastest forward (+Z of the character).
  if (!P.releaseT) {
    let prev = null;
    P.releaseT = findClipTime(P, 'throw', (ch) => {
      const h = ch.worldOf('RightHand').clone(); const v = prev ? h.z - prev.z : 0; prev = h; return v;
    }, 90);
    P.model.position.y = P.sitY; P.play('fidget', { fade: 0, speed: 0.55 });
  }
  let throwStart = -1;
  ui.letterbox(true);
  ui.caption('Period 3 · Maths Test', 3.2);

  function setCam(px, py, pz, lx, ly, lz) {
    camera.position.set(px, py, pz); look.set(lx, ly, lz);
  }
  function applyCam() {
    camera.lookAt(look);
    if (shake > 0) {
      camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake;
      shake = Math.max(0, shake - 0.02);
    }
  }

  /* ---------- PART A: classroom ---------- */
  function partA(dt) {
    animateMates(c, dt, t, impactT > 0 ? TARGET_PANE_CENTER : (t > 7.05 ? P.root.position : null), impactT > 0 ? sstep(impactT, impactT + 0.25, t) : sstep(7.05, 7.4, t) * 0.8);
    // teacher at the board until the slam, then turns round
    if (t < 7.2) { T.root.rotation.y = 0; }
    else {
      once('tturn', () => T.play('idle', { fade: 0.5 }));
      T.root.rotation.y = lerp(0, Math.PI * 0.85, sstep(7.2, 7.8, t));
    }
    T.headYaw = t > 7.2 ? 0.3 * sstep(7.2, 7.8, t) : 0;
    T.update(dt);

    // student: Rodin "sitting and jiggling legs" clip, getting more agitated
    if (t < 7.3) {
      const nerv = sstep(2.5, 4, t);
      if (P.cur) P.cur.timeScale = 0.55 + nerv * 1.1 + sstep(6.4, 7.0, t) * 0.8;
      P.headYaw = Math.sin(t * 2.2) * 0.35 * nerv;
      P.headPitch = 0.25 - 0.25 * sstep(6.3, 6.8, t);
      if (t > 3.9) once('argh', () => { audio.play('argh', { vol: 1 }); ui.subtitle('“Ugh… ARGHHH! I can’t DO this!”', 3.6); });
      if (t > 7.04) once('slam', () => { audio.play('slam', { vol: 1 }); shake = 0.05; c.paper.position.y += 0.03; });
    } else if (throwStart < 0) {
      // stand up (crossfade to idle, rise off the seat) and turn to the window
      once('stand', () => P.play('idle', { fade: 0.45 }));
      P.headYaw = 0; P.headPitch = 0;
      const k = sstep(7.3, 7.8, t);
      P.model.position.y = lerp(P.sitY, 0, k);
      const tc = clamp(t - 7.35, 0, 0.35);
      c.playerChair.position.z = PLAYER_SEAT.z - 0.06 - (1.4 * tc - 0.5 * 4 * tc * tc);
      c.playerChair.rotation.y = -tc * 0.4;
      P.root.position.z = PLAYER_SEAT.z - 0.12 * k;
      P.root.rotation.y = sstep(7.85, 8.35, t) * Math.PI / 2;
      if (t >= 8.35) { throwStart = t; P.play('throw', { fade: 0.15, loop: false }); }
    } else {
      if (!pencilFree && P.cur && P.cur.time >= P.releaseT) release();
    }
    P.update(dt);

    if (pencilFree) stepPencil(dt);

    // ---- camera shots ----
    if (t < 3.6) {
      const k = smooth(t / 3.6);
      setCam(lerp(-3.9, -1.4, k), lerp(2.75, 2.45, k), lerp(-3.7, -3.85, k), lerp(-0.6, 1.6, k), 1.05, lerp(2.2, 0.2, k));
    } else if (t < 5.6) {
      const k = (t - 3.6) / 2;
      setCam(lerp(1.85, 2.0, k), lerp(1.3, 1.25, k), lerp(0.45, 0.3, k), 2.72, 1.12, -0.9);
    } else if (t < 6.55) {
      const k = (t - 5.6) / 0.95;
      setCam(2.47, 1.34 - k * 0.05, -0.74, 2.72, 0.75, -0.42);
    } else if (t < 8.4) {
      const k = (t - 6.55) / 1.85;
      setCam(lerp(1.05, 1.25, k), lerp(1.35, 1.55, k), lerp(0.75, 0.6, k), 2.7, lerp(0.95, 1.3, k), -0.85);
    } else if (!pencilFree) {
      const k = (t - 8.4) / 1.1;
      setCam(lerp(1.35, 1.6, Math.min(k, 1)), lerp(1.75, 1.8, Math.min(k, 1)), lerp(-2.15, -2.05, Math.min(k, 1)), 4.5, 1.35, 0.15);
    } else {
      // impact camera: inside, along the wall looking at the pane; pencil approaching
      const p = pencil.position;
      setCam(3.75, 1.65, 1.55, lerp(p.x, TARGET_PANE_CENTER.x, 0.5), lerp(p.y, 1.38, 0.5), lerp(p.z, 0.35, 0.5));
    }

    if (impactT > 0 && t > impactT + 0.75) { startFlight(); }
  }

  function release() {
    pencilFree = true;
    const wp = pencil.getWorldPosition(new THREE.Vector3());
    const wq = pencil.getWorldQuaternion(new THREE.Quaternion());
    c.group.add(pencil); pencil.position.copy(wp); pencil.quaternion.copy(wq); pencil.scale.setScalar(1);
    // ballistic solution to the target pane centre in 0.2s
    const Tf = 0.2;
    pv.copy(TARGET_PANE_CENTER).add(new THREE.Vector3(0.1, 0, 0)).sub(wp).divideScalar(Tf);
    pv.y += 0.5 * G * Tf;
    tmp.copy(pv).normalize();
    pw.set(-tmp.z, 0, tmp.x).normalize().multiplyScalar(34); // end-over-end tumble
    tsTarget = 0.12;
    audio.play('whoosh', { vol: 0.5, rate: 1.6 });
  }
  function stepPencil(dt) {
    pv.y -= G * dt;
    pencil.position.addScaledVector(pv, dt);
    const q = new THREE.Quaternion().setFromAxisAngle(tmp2.copy(pw).normalize(), pw.length() * dt);
    pencil.quaternion.premultiply(q);
    if (impactT < 0 && pencil.position.x > 4.52) {
      impactT = t;
      shards.shatter(c.targetPane, pencil.position.clone(), pv.clone().multiplyScalar(0.35), -0.03);
      audio.play('glass', { vol: 1 });
      audio.play('ohno', { vol: 0.0 }); // warm decode path
      shake = 0.06;
      tsTarget = 1;
    }
  }

  /* ---------- FLIGHT (outdoor) ---------- */
  let ft = 0, curve = null, cum = null, Ltot = 0, fPhase = 'burst';
  const FT = 8.2; // seconds on the curve
  const camPos = new THREE.Vector3(), prev = new THREE.Vector3();
  let landT = -1, settled = false;
  const ground = landing.clone();
  let exterior = null;

  function startFlight() {
    phase = 'F'; ft = 0; timeScale = 1; tsTarget = 1;
    enterOutdoor();
    audio.stopLoop('classroom', 0.3);
    audio.loop('meadow', 0.25);
    // exterior pane on the school's 2nd floor window
    exterior = makePane(1.8, 1.6);
    exterior.position.copy(SCHOOL_WINDOW).add(new THREE.Vector3(0, 0, 0.12));
    outdoor.add(exterior);
    outdoor.add(pencil);
    pencil.position.copy(SCHOOL_WINDOW).add(new THREE.Vector3(0, 0, -0.25));
    pv.set(0.8, 4.5, 15);
    placeSun(new THREE.Vector3(6, 0, 10), 30);
  }

  function buildCurve(from) {
    const F = ground;
    const M = MOON_POS;
    const pts = [from.clone(), from.clone().add(new THREE.Vector3(4, 10, 14)), new THREE.Vector3(30, 70, 70), new THREE.Vector3(90, 280, 260), new THREE.Vector3(200, 640, 560)];
    // orbit around the moon
    const a = new THREE.Vector3().subVectors(pts[4], M).normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const b = new THREE.Vector3().crossVectors(a, up).normalize();
    const R = MOON_R * 1.55;
    for (let i = 1; i <= 9; i++) {
      const th = (i / 9) * Math.PI * 1.65;
      pts.push(M.clone().addScaledVector(a, Math.cos(th) * R).addScaledVector(b, Math.sin(th) * R).addScaledVector(up, Math.sin(th * 0.5) * 30));
    }
    const last = pts[pts.length - 1];
    pts.push(new THREE.Vector3().lerpVectors(last, F, 0.35).add(new THREE.Vector3(0, 120, 0)));
    pts.push(new THREE.Vector3().lerpVectors(last, F, 0.7).add(new THREE.Vector3(0, 60, 0)));
    pts.push(F.clone().add(new THREE.Vector3(-25, 160, -40)));
    pts.push(F.clone().add(new THREE.Vector3(-4, 28, -7)));
    curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    Ltot = curve.getLength();
    // speed profile f(x): slow start, cruise, braking near the end
    const N = 600; cum = new Float32Array(N + 1); let s = 0;
    for (let i = 0; i <= N; i++) {
      const x = i / N;
      const f = 0.03 + sstep(0, 0.28, x) * (1 - sstep(0.72, 1.0, x) * 0.88);
      cum[i] = s; s += f / N;
    }
    for (let i = 0; i <= N; i++) cum[i] /= s;
  }
  const uAt = (x) => { const N = cum.length - 1, f = clamp(x, 0, 1) * N, i = Math.floor(f); return i >= N ? 1 : lerp(cum[i], cum[i + 1], f - i); };

  function partF(dt) {
    ft += dt;
    for (const o of outShards.list) void o;
    outShards.update(dt); bits.update(dt);
    if (fPhase === 'burst') {
      once('extShatter', () => { outShards.shatter(exterior, SCHOOL_WINDOW.clone().add(new THREE.Vector3(0.3, -0.2, 0.12)), new THREE.Vector3(0, 1, 6), 0); audio.play('glass', { vol: 0.6, rate: 1.1 }); });
      pv.y -= G * dt; pencil.position.addScaledVector(pv, dt);
      pencil.rotateX(-30 * dt);
      setCam(1.0, 1.5, 19.5, lerp(SCHOOL_WINDOW.x, pencil.position.x, 0.6), lerp(SCHOOL_WINDOW.y, pencil.position.y, 0.6), 6);
      if (ft > 0.55) {
        fPhase = 'fly'; ft = 0; buildCurve(pencil.position);
        trail.reset(); audio.play('whoosh', { vol: 1 });
        prev.copy(pencil.position);
      }
    } else if (fPhase === 'fly') {
      const x = ft / FT;
      const u = uAt(x);
      const p = curve.getPointAt(Math.min(u, 1));
      const tg = curve.getTangentAt(Math.min(u, 0.9999));
      prev.copy(pencil.position);
      pencil.position.copy(p);
      // align pencil (long axis = local +Y, tip at -Y) with the motion: tip leads
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), tg);
      pencil.quaternion.copy(q);
      pencil.rotateY(ft * 18); // spin about the long axis (rifling)
      trail.push(p);
      trail.mat.uniforms.size.value = Math.max(1, camera.position.distanceTo(p) / 8);
      trail.mat.uniforms.color.value.set(p.y > 300 && x > 0.6 ? '#ffc078' : '#fff2c4');
      const alt = p.y;
      setSpace(sstep(220, 700, alt));
      scene.fog.far = 520 + alt * 5; scene.fog.near = 70 + alt * 2;
      // camera
      if (x < 0.22 || (x > 0.42 && x < 0.56) || (x > 0.76 && alt > 140)) {
        const back = x > 0.42 && x < 0.56 ? 2.6 : 0.95;
        const side = new THREE.Vector3().crossVectors(tg, new THREE.Vector3(0, 1, 0)).normalize();
        camPos.copy(p).addScaledVector(tg, -back).addScaledVector(side, back * 0.35).add(new THREE.Vector3(0, back * 0.25, 0));
        camera.position.copy(camPos);
        look.copy(p).addScaledVector(tg, back * 1.2);
      } else if (x <= 0.42) {
        // ground shot: watch it streak into the sky
        if (x - dt / FT <= 0.22) camera.position.set(-6, 2.2, 34);
        look.copy(p);
      } else if (x <= 0.76) {
        // wide shot around the moon
        if (!fired.has('moonCam')) { fired.add('moonCam'); camera.position.copy(MOON_POS).add(new THREE.Vector3(-260, -140, -330)); }
        look.lerpVectors(MOON_POS, p, 0.35);
      } else {
        // descent: ground camera near the landing spot
        once('groundCam', () => { camera.position.copy(ground).add(new THREE.Vector3(5.5, 1.1, 7.5)); setSpace(0); scene.fog.far = 520; scene.fog.near = 70; placeSun(ground, 25); });
        look.lerp(p, 1 - Math.exp(-10 * dt));
        setSpace(0); scene.fog.far = 520; scene.fog.near = 70;
      }
      if (x >= 1) {
        fPhase = 'fall'; ft = 0;
        pv.subVectors(pencil.position, prev).divideScalar(dt);
        if (pv.length() > 38) pv.setLength(38);
        pw.set(6, 0, 3);
      }
    } else if (fPhase === 'fall') {
      // free fall with quadratic drag, ground contact, bounce, tumble
      if (!settled) {
        const sp = pv.length();
        pv.y -= G * dt;
        pv.addScaledVector(pv, -0.0157 * sp * dt);
        pencil.position.addScaledVector(pv, dt);
        if (pw.lengthSq() > 1e-4) pencil.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(tmp2.copy(pw).normalize(), pw.length() * dt));
        trail.push(pencil.position);
        if (pencil.position.y <= 0.012) {
          pencil.position.y = 0.012;
          if (landT < 0) {
            landT = ft; audio.play('thud', { vol: 1 }); shake = 0.08;
            bits.burst(pencil.position, 40, { color: '#6cc24a', speed: 2.2, up: 3.2, size: 0.06, life: 1.4 });
            bits.burst(pencil.position, 14, { color: '#8a6a43', speed: 1.4, up: 2, size: 0.04, life: 1.1 });
          }
          if (Math.abs(pv.y) > 1.2) { pv.y *= -0.22; pv.x *= 0.4; pv.z *= 0.4; pw.multiplyScalar(0.6).add(new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(6)); }
          else { settled = true; pencil.rotation.set(Math.PI / 2, 0, Math.random() * 6); trail.hide(); }
        }
      }
      look.lerp(pencil.position, 1 - Math.exp(-8 * dt));
      if (landT >= 0 && ft > landT + 1.6) { ctx.landed && ctx.landed(pencil.position.clone()); startB(); }
    }
    applyCam();
  }

  /* ---------- PART B: back in class ---------- */
  let bt = 0;
  function startB() {
    phase = 'B'; bt = 0;
    trail.hide(); outShards.clear();
    if (exterior) exterior.removeFromParent();
    pencil.visible = false;
    enterClass();
    placeSun(new THREE.Vector3(1, 0, 0), 9, classSun);
    audio.stopLoop('meadow', 0.3);
    audio.loop('classroom', 0.25);
    T.root.position.set(-0.4, 0, 3.35); T.root.rotation.y = Math.PI * 0.85; T.play('idle', { fade: 0 });
    P.model.position.y = 0; P.root.rotation.y = Math.PI / 2; P.headYaw = 0; P.headPitch = 0;
    if (!T.walkSpeed) T.walkSpeed = 1.845 * T.s / T.duration('walk');
  }
  function partB(dt) {
    bt += dt;
    const tgt = P.root.position;
    animateMates(c, dt, bt, tgt, 1);
    // teacher walks over (Rodin walk clip, playback rate matched to ground speed) and points out of the window
    const from = new THREE.Vector3(-0.4, 0, 3.35), to = new THREE.Vector3(1.55, 0, 1.25);
    const wk = clamp((bt - 1.2) / 2.0, 0, 1);
    if (bt > 1.2 && bt < 3.2) {
      const prevP = T.root.position.clone();
      T.root.position.lerpVectors(from, to, smooth(wk));
      const v = prevP.distanceTo(T.root.position) / Math.max(dt, 1e-4);
      const dir = tmp.subVectors(to, from);
      T.root.rotation.y = Math.atan2(dir.x, dir.z);
      T.play('walk', { fade: 0.25, speed: clamp(v / T.walkSpeed, 0.4, 1.6) });
    } else if (bt >= 3.2 && bt < 5.6) {
      // face between the student and the window, point at the window
      const d = tmp.subVectors(tgt, T.root.position);
      const want = Math.atan2(d.x, d.z) + 0.55;
      T.root.rotation.y = THREE.MathUtils.lerp(T.root.rotation.y, want, 1 - Math.exp(-6 * dt));
      T.play('point', { fade: 0.3, at: 0.6 });
      T.headYaw = -0.35;
    } else if (bt >= 5.6) {
      const d = tmp.subVectors(tgt, T.root.position);
      T.root.rotation.y = THREE.MathUtils.lerp(T.root.rotation.y, Math.atan2(d.x, d.z), 1 - Math.exp(-5 * dt));
      T.play('tap', { fade: 0.35 });
      T.headYaw = 0;
    } else T.play('idle', { fade: 0.3 });
    T.update(dt);
    if (bt > 3.0) once('teacher', () => { audio.play('teacher', { vol: 1.1 }); ui.subtitle('“You have to go get that… NOW!”', 3.2); });
    if (bt > 6.4) once('ohno', () => { audio.play('ohno', { vol: 1 }); ui.subtitle('“Oh no…”', 2.6); });
    // student: stunned, turns to the teacher, then slumps (Rodin sad idle)
    if (bt < 0.05) P.play('idle', { fade: 0 });
    const sl = sstep(4.6, 5.4, bt);
    const hd = tmp.subVectors(T.root.position, P.root.position);
    P.root.rotation.y = lerp(Math.PI / 2, Math.atan2(hd.x, hd.z), sl);
    if (bt > 6.1) P.play('sad', { fade: 0.6 });
    P.update(dt);

    if (bt < 1.6) setCam(3.9, 1.95, 2.0, 1.2, 1.25, -0.6);
    else if (bt < 6.3) {
      const k = (bt - 1.6) / 4.7;
      const th = T.root.position;
      setCam(lerp(3.85, 3.65, k), lerp(1.7, 1.62, k), lerp(-1.35, -1.1, k), th.x, 1.35, th.z);
    } else {
      // close on the student's face as he slumps: camera in front of him, a little low, slowly pushing in
      const k = sstep(6.3, 9.2, bt);
      const pr = P.root.position, ry = P.root.rotation.y;
      const fx = Math.sin(ry), fz = Math.cos(ry), sx = Math.cos(ry), sz = -Math.sin(ry);
      const d = lerp(1.45, 1.15, k), side = 0.35;
      setCam(pr.x + fx * d + sx * side, lerp(1.0, 0.95, k), pr.z + fz * d + sz * side, pr.x, 1.12, pr.z);
    }
    applyCam();
    if (bt > 9.0) once('fade', () => ui.fade(1, 0.7));
    if (bt > 9.8) return 'done';
  }

  return {
    update(rawDt) {
      timeScale = lerp(timeScale, tsTarget, 1 - Math.exp(-(tsTarget < timeScale ? 14 : 3) * rawDt));
      const dt = rawDt * timeScale;
      shards.update(dt);
      if (phase === 'A') { t += dt; partA(dt); applyCam(); }
      else if (phase === 'F') partF(dt);
      else if (phase === 'B') return partB(dt);
    },
    skip() { return 'done'; },
    get debug() { return { phase, fPhase, t, ft, bt, pencil: pencil.position.toArray().map((v) => +v.toFixed(2)), cam: camera.position.toArray().map((v) => +v.toFixed(2)) }; },
    dispose() {
      shards.clear(); outShards.clear(); trail.hide(); trail.points.removeFromParent(); bits.mesh.removeFromParent();
      if (exterior) exterior.removeFromParent();
      pencil.removeFromParent();
      c.group.visible = false; ui.letterbox(false); ui.subtitle('', 0.01); ui.caption('', 0.01);
      setSpace(0); scene.fog.near = 70; scene.fog.far = 520; hemi.groundColor.set('#5e7a3c'); hemi.intensity = 1.15; sun.intensity = 2.9;
      audio.stopLoop('classroom'); audio.stopLoop('meadow');
    },
  };
}
