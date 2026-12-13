import '@fontsource/chewy';
import '@fontsource/itim';
import './style.css';
import * as THREE from 'three';
import { renderer, scene, camera, sky, stars, audio, input, settings, save, writeSave, resetSave, placeSun, setSpace, hemi, sun, updateInputHold, setJoyVisible, isTouch, damp, sunDir } from './core.js';
import { loadModels, getModel, Char } from './models.js';
import { buildOutdoor, updateOutdoor, GRASS_AREA, GATE, colliders } from './outdoor.js';
import { buildClassroom, sitDown } from './classroom.js';
import { createIntro } from './intro.js';
import { createCar, createDrive } from './drive.js';
import { GrassField, createField, UPGRADES } from './field.js';
import { ui } from './ui.js';

const SOUNDS = ['glass', 'whoosh', 'pluck', 'cash', 'engine', 'meadow', 'classroom', 'found', 'thud', 'click', 'buy', 'beep', 'slam', 'music', 'teacher', 'argh', 'yay', 'ohno'];

let state = 'loading', paused = false;
let outdoor, grass, car, cls = null, intro = null, drive = null, field = null, menuRig = null;
let fpsAcc = 0, fpsN = 0;

async function boot() {
  ui.setUpgrades(UPGRADES);
  let modelP = 0, audioN = 0;
  const prog = () => ui.loading(modelP * 0.6 + (audioN / SOUNDS.length) * 0.4);
  await Promise.all([
    document.fonts.load('40px Chewy'), document.fonts.load('20px Itim'),
    loadModels((p) => { modelP = p; prog(); }),
    audio.load(SOUNDS, () => { audioN++; prog(); }),
  ]);
  modelP = 1; prog();
  ui.loading(1, 'Growing the grass…');
  await new Promise((r) => setTimeout(r, 30));

  outdoor = buildOutdoor();
  scene.add(outdoor);
  grass = new GrassField(outdoor);
  car = createCar();
  outdoor.add(car.root);
  car.root.position.set(-6, 0, 283); car.root.rotation.y = 0.4;
  buildMenuScene();
  // warm up shaders
  renderer.compile(scene, camera);
  ui.hideLoading();
  toMenu();
  requestAnimationFrame(loop);
}

/* ---------------- main menu backdrop: kid sitting on a rock looking over the long grass ---------------- */
function buildMenuScene() {
  const rock = getModel('N_rock_moss'); rock.scale.set(1.25, 0.95, 1.25); rock.position.set(5.4, 0, 305.6); rock.rotation.y = 0.6;
  outdoor.add(rock);
  colliders.push({ x: 5.4, z: 305.6, r: 0.95 });
  grass.keepClear(5.4, 305.6, 1.1);
  rock.updateMatrixWorld(true);
  const rc = new THREE.Raycaster(new THREE.Vector3(5.38, 5, 305.5), new THREE.Vector3(0, -1, 0));
  const hit = rc.intersectObject(rock, true)[0];
  const top = hit ? hit.point.y : new THREE.Box3().setFromObject(rock).max.y;
  menuRig = new Char('student');
  menuRig.root.position.set(5.35, 0, 305.45); menuRig.root.rotation.y = 0.35;
  sitDown(menuRig, 'fidget', top - 0.02);
  menuRig.play('fidget', { fade: 0, speed: 0.35 });
  outdoor.add(menuRig.root);
}

function menuIdle(t, dt) {
  menuRig.headYaw = Math.sin(t * 0.3) * 0.3;
  menuRig.headPitch = -0.08 + Math.sin(t * 0.5) * 0.05;
  menuRig.update(dt);
}

function toMenu() {
  disposeAll();
  state = 'menu'; paused = false;
  ui.hud('none'); ui.pause(false); ui.hideEnd(); ui.letterbox(false); ui.clearTexts();
  menuRig.root.visible = true;
  outdoor.visible = true;
  setSpace(0); scene.fog.near = 70; scene.fog.far = 520;
  ui.fade(0, 0.8);
  ui.menu(true, onMenu);
  audio.stopAll(0.5);
  setTimeout(() => { if (state === 'menu') { audio.loop('music', 0.55, 1, true); audio.loop('meadow', 0.18); } }, 300);
  setJoyVisible(false);
}

function onMenu(act) {
  audio.unlock();
  if (act === 'continue') {
    ui.menu(false);
    if (save.stage === 'field' && save.pencil) startField();
    else if (save.stage === 'drive' && save.pencil) startDrive();
    else startIntro();
  } else if (act === 'new') {
    const go = () => { resetSave(); ui.menu(false); startIntro(); };
    if (save.started) ui.confirm('Start over?', 'Your coins and upgrades will be reset.', (y) => y && go());
    else go();
  } else if (act === 'settings') ui.settings(() => {});
  else if (act === 'quit') { audio.stopAll(); ui.bye(); }
}

function pickPencilSpot() {
  const x = (Math.random() * 2 - 1) * 30;
  const z = 312 + Math.random() * 50;
  return new THREE.Vector3(x, 0, z);
}

function startIntro() {
  disposeAll();
  state = 'intro';
  save.started = true; save.stage = 'intro'; writeSave();
  audio.stopAll(0.4);
  menuRig.root.visible = false;
  if (!cls) { cls = buildClassroom(); scene.add(cls.group); }
  else { scene.remove(cls.group); cls = buildClassroom(); scene.add(cls.group); }
  grass.regrow();
  const landing = pickPencilSpot();
  save.pencil = { x: landing.x, z: landing.z }; save.bag = 0; save.playTime = 0;
  intro = createIntro({
    cls, outdoor, landing,
    landed: (p) => {
      const x = Math.max(GRASS_AREA.x0 + 3, Math.min(GRASS_AREA.x1 - 3, p.x));
      const z = Math.max(GRASS_AREA.z0 + 6, Math.min(GRASS_AREA.z1 - 3, p.z));
      save.pencil = { x, z }; writeSave();
    },
  });
  ui.fade(0, 0.6);
  ui.hud('none');
  setJoyVisible(false);
}

function startDrive() {
  disposeAll();
  state = 'drive';
  save.stage = 'drive'; writeSave();
  if (cls) cls.group.visible = false;
  outdoor.visible = true; menuRig.root.visible = false;
  setSpace(0); scene.fog.near = 70; scene.fog.far = 520; hemi.intensity = 1.15; sun.intensity = 2.9;
  drive = createDrive({ car });
  ui.fade(0, 0.8);
  setJoyVisible(true);
}

function startField() {
  disposeAll();
  state = 'field';
  save.stage = 'field'; writeSave();
  if (cls) cls.group.visible = false;
  outdoor.visible = true; menuRig.root.visible = false;
  setSpace(0); scene.fog.near = 70; scene.fog.far = 520; hemi.intensity = 1.15; sun.intensity = 2.9;
  car.root.position.set(-6, 0, 283); car.root.rotation.y = 0.4;
  field = createField({ outdoor, grass });
  ui.fade(0, 0.8);
  setJoyVisible(true);
}

function disposeAll() {
  if (intro) { intro.dispose(); intro = null; }
  if (drive) { drive.dispose(); drive = null; }
  if (field) { field.dispose(); field = null; }
  input.consumeTaps(); input.doubleTap = false;
  ui.closeShop(); ui.clearTexts();
}

/* pause / in-game menu button */
ui.onPause((act) => {
  if (act === 'open') { if (state === 'menu') return; paused = true; ui.pause(true); audio.ctx.suspend?.(); }
  else if (act === 'resume') { paused = false; ui.pause(false); audio.ctx.resume(); }
  else if (act === 'settings') { ui.pause(false); ui.settings(() => ui.pause(true)); }
  else if (act === 'mainmenu') { audio.ctx.resume(); if (field) field.persist(); ui.fade(1, 0.35); setTimeout(toMenu, 380); }
});
addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if (state === 'intro' && !paused) { skipIntro(); return; }
    if (state === 'drive' || state === 'field') {
      if (paused) { paused = false; ui.pause(false); audio.ctx.resume(); }
      else { paused = true; ui.pause(true); audio.ctx.suspend?.(); }
    }
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden && (state === 'drive' || state === 'field')) { paused = true; ui.pause(true); audio.ctx.suspend?.(); } });

let skipping = false;
function skipIntro() {
  if (skipping) return; skipping = true;
  ui.fade(1, 0.35);
  setTimeout(() => { skipping = false; startDrive(); }, 380);
}

/* ---------------- loop ---------------- */
let last = performance.now(), menuT = 0;
const menuCam = new THREE.Vector3(1.6, 1.55, 300.8), menuLook = new THREE.Vector3(8.2, 1.1, 309.5);
let frozen = false;
function loop(now) {
  requestAnimationFrame(loop);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (frozen) return;
  tick(dt);
  renderer.render(scene, camera);
}
function tick(dt) {
  if (settings.fps) { fpsAcc += dt; fpsN++; if (fpsAcc > 0.5) { ui.fps(Math.round(fpsN / fpsAcc) + ' fps'); fpsAcc = 0; fpsN = 0; } }
  updateInputHold();
  if (!paused) {
    if (state === 'menu') {
      menuT += dt;
      grass.uTime.value += dt;
      grass.uPlayer.value.set(5.35, 0, 305.45);
      menuIdle(menuT, dt);
      camera.position.set(menuCam.x + Math.sin(menuT * 0.13) * 0.5, menuCam.y + Math.sin(menuT * 0.21) * 0.08, menuCam.z + Math.cos(menuT * 0.11) * 0.25);
      camera.lookAt(menuLook);
      placeSun(new THREE.Vector3(6, 0, 310), 20);
    } else if (state === 'intro') {
      if (input.doubleTap) { input.doubleTap = false; skipIntro(); }
      if (input.taps.length) { input.consumeTaps(); ui.showSkip(); }
      grass.uTime.value += dt;
      const r = intro && intro.update(dt);
      if (r === 'done' && !skipping) { skipping = true; setTimeout(() => { skipping = false; startDrive(); }, 50); }
    } else if (state === 'drive') {
      grass.uTime.value += dt;
      input.consumeTaps();
      const r = drive.update(dt);
      if (r === 'arrived') startField();
    } else if (state === 'field') {
      const r = field.update(dt);
      if (r && r.result === 'won') {
        state = 'end';
        ui.end(r, (act) => {
          ui.hideEnd();
          if (act === 'again') { ui.fade(1, 0.4); setTimeout(startIntro, 420); }
          else { ui.fade(1, 0.35); setTimeout(toMenu, 380); }
        });
      }
    } else if (state === 'end') {
      field && field.update(dt);
    }
    updateOutdoor(outdoor, dt);
  }
  sky.position.copy(camera.position);
  stars.position.copy(camera.position);
}

// debug hooks for automated testing (?debug in URL)
if (location.search.includes('debug')) {
  window.__game = {
    get state() { return state; },
    freeze(v) { frozen = v; },
    advance(sec, step = 1 / 30) { for (let t = 0; t < sec; t += step) tick(step); renderer.render(scene, camera); },
    startIntro, startDrive, startField, toMenu,
    camera, scene, look(px, py, pz, lx, ly, lz) { camera.position.set(px, py, pz); camera.lookAt(lx, ly, lz); renderer.render(scene, camera); },
    input, save, get intro() { return intro && intro.debug; }, get field() { return field && field.debug; }, get calls() { return renderer.info.render.calls + ' calls ' + renderer.info.render.triangles + ' tris'; }, hideUI() { document.querySelector('#menu').classList.remove('show'); },
  };
}

boot().catch((e) => { console.error(e); ui.loading(0, 'Something went wrong loading the game. Please refresh.'); });
