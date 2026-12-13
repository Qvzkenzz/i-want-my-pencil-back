import * as THREE from 'three';

export const isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;

/* ---------------- settings & save ---------------- */
const SKEY = 'iwmpb_settings_v1';
export const settings = Object.assign(
  { music: 0.5, sfx: 0.9, quality: isTouch ? 'low' : 'high', fps: false },
  safeParse(localStorage.getItem(SKEY))
);
export function saveSettings() { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch (e) {} }

const GKEY = 'iwmpb_save_v1';
export function defaultSave() {
  return { started: false, stage: 'intro', coins: 0, owned: {}, totalPlucked: 0, wins: 0, pencil: null, bestTime: null };
}
export const save = Object.assign(defaultSave(), safeParse(localStorage.getItem(GKEY)));
export function writeSave() { try { localStorage.setItem(GKEY, JSON.stringify(save)); } catch (e) {} }
export function resetSave() { const d = defaultSave(); for (const k in save) delete save[k]; Object.assign(save, d); writeSave(); }
function safeParse(s) { try { return JSON.parse(s) || {}; } catch (e) { return {}; } }

/* ---------------- renderer / scene / camera ---------------- */
export const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('app').appendChild(renderer.domElement);

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 9000);
scene.add(camera);

export const hemi = new THREE.HemisphereLight(0xd6ecff, 0x5e7a3c, 1.15);
export const sun = new THREE.DirectionalLight(0xffe0b0, 2.9);
sun.castShadow = true;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.035;
scene.add(hemi, sun, sun.target);
export const sunDir = new THREE.Vector3(0.5, 0.55, -0.67).normalize();

export function placeSun(focus, extent = 30, dir = sunDir) {
  sun.position.copy(focus).addScaledVector(dir, 120);
  sun.target.position.copy(focus);
  const c = sun.shadow.camera;
  if (c.right !== extent) {
    c.left = -extent; c.right = extent; c.top = extent; c.bottom = -extent;
    c.near = 1; c.far = 260; c.updateProjectionMatrix();
  }
}

export function applyQuality() {
  const hi = settings.quality === 'high';
  renderer.setPixelRatio(Math.min(devicePixelRatio, hi ? 1.75 : 1.2));
  const size = hi ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== size) {
    sun.shadow.mapSize.set(size, size);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  renderer.setSize(innerWidth, innerHeight);
}
function onResize() {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 0.8 ? 68 : 55;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', onResize);
applyQuality(); onResize();

/* ---------------- sky ---------------- */
export const skyU = {
  top: { value: new THREE.Color('#4d8fdc') },
  mid: { value: new THREE.Color('#bfe1f6') },
  bottom: { value: new THREE.Color('#f9d6a0') },
  sunDir: { value: sunDir },
  space: { value: 0 },
};
const skyMat = new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
  vertexShader: `varying vec3 vDir;
    void main(){ vDir = normalize(position); vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position = p.xyww; }`,
  fragmentShader: `uniform vec3 top, mid, bottom, sunDir; uniform float space; varying vec3 vDir;
    void main(){
      vec3 d = normalize(vDir); float h = d.y;
      vec3 c = h > 0.0 ? mix(mid, top, pow(clamp(h,0.,1.), 0.55)) : mix(mid, bottom, clamp(-h*4.,0.,1.));
      float s = max(dot(d, normalize(sunDir)), 0.);
      c += vec3(1.0,0.86,0.62)*pow(s, 600.)*3.0 + vec3(1.0,0.72,0.42)*pow(s, 9.)*0.28;
      vec3 sp = mix(vec3(0.004,0.006,0.02), vec3(0.02,0.03,0.08), clamp(h*0.5+0.5,0.,1.));
      c = mix(c, sp, space);
      gl_FragColor = vec4(c,1.);
      #include <colorspace_fragment>
    }`,
});
export const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), skyMat);
sky.frustumCulled = false; sky.renderOrder = -10;
scene.add(sky);

const starGeo = new THREE.BufferGeometry();
{
  const n = 1600, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, r = 4500, s = Math.sqrt(1 - u * u);
    p[i * 3] = Math.cos(t) * s * r; p[i * 3 + 1] = u * r; p[i * 3 + 2] = Math.sin(t) * s * r;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
}
export const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
stars.frustumCulled = false; stars.renderOrder = -9;
scene.add(stars);

scene.fog = new THREE.Fog(new THREE.Color('#cfe4ef'), 70, 520);
export function setSpace(v) {
  skyU.space.value = v;
  stars.material.opacity = Math.max(0, (v - 0.3) / 0.7);
  stars.visible = v > 0.3;
  hemi.intensity = 1.15 * (1 - v * 0.7);
}

/* ---------------- audio ---------------- */
class AudioSys {
  constructor() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
    this.musicBus = this.ctx.createGain(); this.musicBus.connect(this.master);
    this.sfxBus = this.ctx.createGain(); this.sfxBus.connect(this.master);
    this.buf = {}; this.loops = {};
    this.apply();
  }
  apply() { this.musicBus.gain.value = settings.music; this.sfxBus.gain.value = settings.sfx; }
  /**
   * Browsers start audio "suspended" until the player touches/clicks/presses a key.
   * iPhone/iPad also mute Web Audio when the silent switch is on unless the page uses the "playback" session.
   */
  unlock() {
    const ctx = this.ctx;
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (_) {}
    if (ctx.state !== 'running') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
    if (!this._primed) {
      this._primed = true;
      // classic iOS unlock: play a 1-sample silent buffer inside the gesture
      try { const b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(0); } catch (_) {}
      // an <audio> element playing silence moves older iOS into the "playback" category (ignores the mute switch)
      try {
        const el = document.createElement('audio');
        el.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAABErAAABAAgAZGF0YQAAAAA=';
        el.loop = true; el.setAttribute('playsinline', ''); el.volume = 0.01;
        const pp = el.play(); if (pp && pp.catch) pp.catch(() => {});
        this._silent = el;
      } catch (_) {}
    }
  }
  /** resume after pause / tab switch (iOS can leave the context "interrupted") */
  resume() { if (this.ctx.state !== 'running') { const p = this.ctx.resume(); if (p && p.catch) p.catch(() => {}); } }
  suspend() { if (this.ctx.state === 'running') { const p = this.ctx.suspend(); if (p && p.catch) p.catch(() => {}); } }
  async load(names, onEach) {
    await Promise.all(names.map(async (n) => {
      try {
        const r = await fetch(`/audio/${n}.mp3?v=2`); // bump when sound files change (they are cached for a week)
        const ab = await r.arrayBuffer();
        this.buf[n] = await new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej));
      } catch (e) { console.warn('audio', n, e); }
      onEach && onEach();
    }));
  }
  play(name, { vol = 1, rate = 1, loop = false, music = false, offset = 0 } = {}) {
    const b = this.buf[name]; if (!b) return null;
    const s = this.ctx.createBufferSource(); s.buffer = b; s.loop = loop; s.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = vol;
    s.connect(g); g.connect(music ? this.musicBus : this.sfxBus);
    s.start(0, offset);
    return { s, g };
  }
  loop(name, vol, rate = 1, music = false) {
    let l = this.loops[name];
    const t = this.ctx.currentTime;
    if (!l) { l = this.play(name, { vol: 0, rate, loop: true, music }); if (!l) return; this.loops[name] = l; }
    l.g.gain.setTargetAtTime(vol, t, 0.12);
    l.s.playbackRate.setTargetAtTime(rate, t, 0.05);
  }
  stopLoop(name, fade = 0.4) {
    const l = this.loops[name]; if (!l) return;
    const t = this.ctx.currentTime;
    l.g.gain.setTargetAtTime(0, t, fade / 4);
    try { l.s.stop(t + fade + 0.05); } catch (e) {}
    delete this.loops[name];
  }
  stopAll(fade = 0.4) { for (const k of Object.keys(this.loops)) this.stopLoop(k, fade); }
}
export const audio = new AudioSys();
// unlock audio on the very first interaction anywhere on the page (menu buttons, canvas, keyboard)
for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) document.addEventListener(ev, () => audio.unlock(), { capture: true, passive: true });

/* ---------------- input ---------------- */
export const input = {
  keys: new Set(),
  joy: { active: false, x: 0, y: 0, ox: 0, oy: 0 },
  taps: [],
  doubleTap: false,
  heldTouch: false,
  mouseDown: false,
  secondary: 0,
  look: { x: 0, y: 0 },   // accumulated camera-drag pixels (consumed by the game)
  zoom: 0,                // accumulated wheel / pinch zoom
  camSplit: false,        // touch: left half = joystick, right half = camera drag (set by the field)
  consumeLook() { const l = { x: this.look.x, y: this.look.y, z: this.zoom }; this.look.x = this.look.y = 0; this.zoom = 0; return l; },
  get action() {
    return this.keys.has('Space') || this.keys.has('KeyF') || this.mouseDown || this.secondary > 0 || this.heldTouch;
  },
  consumeTaps() { const t = this.taps; this.taps = []; return t; },
  axis() {
    let x = 0, y = 0;
    const k = this.keys;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) y -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y += 1;
    if (this.joy.active) { x += this.joy.x; y += this.joy.y; }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    return { x, y };
  },
};
addEventListener('keydown', (e) => { input.keys.add(e.code); if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code) && e.target === document.body) e.preventDefault(); });
addEventListener('keyup', (e) => input.keys.delete(e.code));
addEventListener('blur', () => { input.keys.clear(); input.mouseDown = false; input.secondary = 0; input.heldTouch = false; });

const ptrs = new Map();
let joyOwner = null, lastTap = 0;
const cvs = renderer.domElement;
const joyEl = document.createElement('div'); joyEl.id = 'joy'; joyEl.innerHTML = '<div class="knob"></div>';
document.body.appendChild(joyEl);
export function setJoyVisible(v) { joyEl.dataset.enabled = v ? '1' : '0'; if (!v) joyEl.classList.remove('on'); }
cvs.addEventListener('pointerdown', (e) => {
  audio.unlock();
  try { cvs.setPointerCapture(e.pointerId); } catch (_) {}
  const p = { sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, t: performance.now(), moved: false, type: e.pointerType, joy: false };
  ptrs.set(e.pointerId, p);
  if (e.pointerType === 'mouse') { input.mouseDown = e.button === 0; p.cam = e.button !== 0; }
  else if (joyOwner === null && !(input.camSplit && e.clientX > innerWidth * 0.5)) { joyOwner = e.pointerId; p.joy = true; input.joy.ox = e.clientX; input.joy.oy = e.clientY; }
  else { p.cam = true; p.hold = true; p.held = false; }
});
cvs.addEventListener('wheel', (e) => { input.zoom += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
cvs.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  let dx = p.x - p.sx, dy = p.y - p.sy;
  const fx = e.clientX - (p.lx ?? p.sx), fy = e.clientY - (p.ly ?? p.sy);
  p.lx = e.clientX; p.ly = e.clientY;
  if (!p.moved && Math.hypot(dx, dy) > 11) {
    p.moved = true;
    // a mouse drag turns the camera instead of plucking
    if (p.type === 'mouse') { p.cam = true; input.mouseDown = false; }
    // a camera finger that starts moving stops counting as "hold to pluck"
    if (p.hold) { p.hold = false; if (p.held) { p.held = false; input.secondary = Math.max(0, input.secondary - 1); } }
  }
  if (p.cam && p.moved) { input.look.x += fx; input.look.y += fy; }
  // two-finger pinch on the camera finger + joystick finger is ignored; pinch between two camera fingers zooms
  if (p.joy && p.moved) {
    const R = 60, d = Math.hypot(dx, dy);
    if (d > R * 1.25) { const k = (d - R * 1.25) / d; p.sx += dx * k; p.sy += dy * k; dx = p.x - p.sx; dy = p.y - p.sy; }
    input.joy.active = true;
    input.joy.x = Math.max(-1, Math.min(1, dx / R));
    input.joy.y = Math.max(-1, Math.min(1, dy / R));
    input.heldTouch = false;
    if (joyEl.dataset.enabled === '1') {
      joyEl.classList.add('on');
      joyEl.style.transform = `translate(${p.sx}px,${p.sy}px)`;
      joyEl.firstChild.style.transform = `translate(${input.joy.x * 34}px,${input.joy.y * 34}px)`;
    }
  }
});
function endPtr(e) {
  const p = ptrs.get(e.pointerId); if (!p) return;
  ptrs.delete(e.pointerId);
  const now = performance.now();
  if (!p.moved && now - p.t < 300) {
    input.taps.push({ x: p.x, y: p.y, t: now });
    if (now - lastTap < 380) input.doubleTap = true;
    lastTap = now;
  }
  if (p.type === 'mouse') input.mouseDown = false;
  else if (p.cam) { if (p.held) input.secondary = Math.max(0, input.secondary - 1); }
  else if (p.joy) { joyOwner = null; input.joy.active = false; input.joy.x = input.joy.y = 0; input.heldTouch = false; joyEl.classList.remove('on'); }
}
cvs.addEventListener('pointerup', endPtr);
cvs.addEventListener('pointercancel', endPtr);
cvs.addEventListener('contextmenu', (e) => e.preventDefault());
export function updateInputHold() {
  // a still camera-side finger becomes "hold to keep plucking" after a moment
  const now = performance.now();
  for (const p of ptrs.values()) if (p.hold && !p.held && !p.moved && now - p.t > 280) { p.held = true; input.secondary++; }
  if (joyOwner !== null) {
    const p = ptrs.get(joyOwner);
    input.heldTouch = !!p && !p.moved && performance.now() - p.t > 320;
  }
}

/* ---------------- helpers ---------------- */
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const smooth = (t) => t * t * (3 - 2 * t);
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export function dampAngle(a, b, k, dt) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2;
  return a + d * (1 - Math.exp(-k * dt));
}

export function textTexture(text, { w = 512, h = 128, bg = null, color = '#222', font = 'Chewy', size = 90, stroke = null, strokeW = 10, align = 'center', lines = null } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.textAlign = align; g.textBaseline = 'middle';
  g.font = `${size}px ${font}`;
  const L = lines || [text];
  L.forEach((ln, i) => {
    const y = h / 2 + (i - (L.length - 1) / 2) * size * 1.1;
    const x = align === 'center' ? w / 2 : 24;
    if (stroke) { g.lineWidth = strokeW; g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(ln, x, y); }
    g.fillStyle = color; g.fillText(ln, x, y);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
