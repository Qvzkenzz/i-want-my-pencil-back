import { isTouch, settings, saveSettings, audio, applyQuality, save } from './core.js';

const root = document.getElementById('ui');

const PENCIL_SVG = `<svg viewBox="0 0 60 220" class="pencil-svg" aria-hidden="true">
  <defs><linearGradient id="pg" x1="0" x2="1"><stop offset="0" stop-color="#f7c52b"/><stop offset=".5" stop-color="#ffe07a"/><stop offset="1" stop-color="#e2a81a"/></linearGradient></defs>
  <rect x="10" y="4" width="40" height="30" rx="9" fill="#f28aa2" stroke="#3b2618" stroke-width="5"/>
  <rect x="8" y="30" width="44" height="22" fill="#cfd3da" stroke="#3b2618" stroke-width="5"/>
  <line x1="8" y1="41" x2="52" y2="41" stroke="#9aa0a8" stroke-width="3"/>
  <rect x="10" y="50" width="40" height="120" fill="url(#pg)" stroke="#3b2618" stroke-width="5"/>
  <line x1="30" y1="54" x2="30" y2="166" stroke="#d9a01a" stroke-width="3"/>
  <path d="M10 168 L50 168 L30 210 Z" fill="#f0c896" stroke="#3b2618" stroke-width="5" stroke-linejoin="round"/>
  <path d="M24 196 L36 196 L30 212 Z" fill="#3b3b40"/>
</svg>`;
const CURSOR_SVG = `<svg viewBox="0 0 40 40" class="cur-svg"><g transform="rotate(-45 20 20)"><rect x="15" y="2" width="10" height="7" rx="2" fill="#f28aa2" stroke="#3b2618" stroke-width="2"/><rect x="15" y="9" width="10" height="20" fill="#f7c52b" stroke="#3b2618" stroke-width="2"/><path d="M15 29 L25 29 L20 38 Z" fill="#f0c896" stroke="#3b2618" stroke-width="2" stroke-linejoin="round"/></g></svg>`;

root.innerHTML = `
<div id="loading" class="screen show">
  <div class="load-title">I want my <b>PENCIL</b> back</div>
  <div class="load-bar"><i></i></div>
  <div class="load-tip">Sharpening pencils…</div>
</div>
<div id="menu" class="screen">
  <div class="title">
    ${PENCIL_SVG}
    <div class="title-text">
      <div class="t-small">i want my</div>
      <div class="t-big">PENCIL</div>
      <div class="t-mid">BACK!</div>
    </div>
  </div>
  <nav class="menu-list">
    <button data-act="continue">Continue</button>
    <button data-act="new">New Game</button>
    <button data-act="settings">Settings</button>
    <button data-act="quit">Quit</button>
    <span class="cursor">${CURSOR_SVG}</span>
  </nav>
  <div class="menu-foot">
    <div>3D models &amp; animation by Hyper3D Rodin · Voices &amp; sound by ElevenLabs</div>
  </div>
  <div class="menu-keys"><span class="k">↑</span><span class="k">↓</span> Move <span class="k wide">Enter</span> Select</div>
  <div class="menu-ver">I Want My Pencil Back · Early Access v0.1</div>
</div>
<div id="hud">
  <div class="pills">
    <div class="pill coins"><span class="coin-i"></span><b id="coins">0</b></div>
    <div class="pill bag"><span class="grass-i"></span><b id="bag">0/20</b></div>
    <div class="pill det"><span>📡</span><div class="det-bar"><i></i></div></div>
  </div>
  <button id="menuBtn" aria-label="Menu"><span></span><span></span><span></span></button>
  <div id="objective"></div>
  <div id="nav"><div class="arrow">➤</div><div class="dist"></div></div>
</div>
<div id="hint"></div>
<div id="toast"></div>
<div id="caption"></div>
<div id="subtitle"></div>
<div id="lb-top" class="lb"></div><div id="lb-bot" class="lb"></div>
<div id="skip">${isTouch ? 'Double-tap to skip' : 'Press Esc to skip'}</div>
<div id="shop" class="panel">
  <div class="panel-head"><h2>Garden Shop</h2><div class="shop-coins"><span class="coin-i"></span><b id="shopCoins">0</b></div><button class="x" data-close>✕</button></div>
  <div class="shop-grid" id="shopGrid"></div>
</div>
<div id="pause" class="screen modal">
  <div class="card"><h2>Paused</h2>
    <button data-act="resume">Resume</button>
    <button data-act="settings">Settings</button>
    <button data-act="mainmenu">Main Menu</button>
  </div>
</div>
<div id="settings" class="screen modal">
  <div class="card"><h2>Settings</h2>
    <label>Music <input type="range" min="0" max="1" step="0.05" id="sMusic"></label>
    <label>Sound effects <input type="range" min="0" max="1" step="0.05" id="sSfx"></label>
    <div class="seg"><span>Graphics</span><button data-q="low">Smooth</button><button data-q="high">Pretty</button></div>
    <div class="seg"><span>Show FPS</span><button data-fps="0">Off</button><button data-fps="1">On</button></div>
    <button data-act="back">Back</button>
  </div>
</div>
<div id="confirm" class="screen modal">
  <div class="card"><h2 id="cfTitle"></h2><p id="cfText"></p>
    <button data-cf="yes">Yes</button><button data-cf="no">No</button></div>
</div>
<div id="end" class="screen modal">
  <div class="card end-card">
    <div class="end-pencil">${PENCIL_SVG}</div>
    <h2>You got your pencil back!</h2>
    <div class="stats" id="endStats"></div>
    <button data-act="again">Throw it again!</button>
    <button data-act="mainmenu">Main Menu</button>
  </div>
</div>
<div id="bye" class="screen"><div>Thanks for playing!<small>Close the tab to quit · tap to go back</small></div></div>
<div id="fade"></div>
<div id="fps"></div>
`;

const $ = (s) => root.querySelector(s);
const show = (el, v) => el.classList.toggle('show', !!v);
const timers = {};
function timed(key, el, secs, text) {
  if (text !== undefined) el.innerHTML = text;
  show(el, true);
  clearTimeout(timers[key]);
  if (secs) timers[key] = setTimeout(() => show(el, false), secs * 1000);
}
function click() { audio.unlock(); audio.play('click', { vol: 0.7 }); }

/* menu keyboard / pointer selection with the pencil cursor */
let menuSel = 0, menuHandler = null;
const menuBtns = () => [...root.querySelectorAll('#menu .menu-list button')].filter((b) => b.style.display !== 'none');
function placeCursor() {
  const b = menuBtns()[menuSel]; if (!b) return;
  const cur = $('#menu .cursor');
  cur.style.transform = `translate(${b.offsetLeft - 56}px, ${b.offsetTop + b.offsetHeight / 2 - 22}px)`;
  menuBtns().forEach((x, i) => x.classList.toggle('sel', i === menuSel));
}
root.querySelectorAll('#menu .menu-list button').forEach((b) => {
  b.addEventListener('pointerenter', () => { const i = menuBtns().indexOf(b); if (i !== menuSel) { menuSel = i; placeCursor(); audio.play('click', { vol: 0.25, rate: 1.4 }); } });
  b.addEventListener('click', () => { click(); menuHandler && menuHandler(b.dataset.act); });
});
addEventListener('keydown', (e) => {
  if (!$('#menu').classList.contains('show') || document.querySelector('.modal.show')) return;
  const n = menuBtns().length;
  if (e.code === 'ArrowDown' || e.code === 'KeyS') { menuSel = (menuSel + 1) % n; placeCursor(); audio.play('click', { vol: 0.3, rate: 1.4 }); }
  if (e.code === 'ArrowUp' || e.code === 'KeyW') { menuSel = (menuSel - 1 + n) % n; placeCursor(); audio.play('click', { vol: 0.3, rate: 1.4 }); }
  if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); click(); menuHandler && menuHandler(menuBtns()[menuSel].dataset.act); }
});
addEventListener('resize', () => placeCursor());

/* settings */
const sMusic = $('#sMusic'), sSfx = $('#sSfx');
function syncSettings() {
  sMusic.value = settings.music; sSfx.value = settings.sfx;
  root.querySelectorAll('[data-q]').forEach((b) => b.classList.toggle('on', b.dataset.q === settings.quality));
  root.querySelectorAll('[data-fps]').forEach((b) => b.classList.toggle('on', (b.dataset.fps === '1') === !!settings.fps));
  show($('#fps'), settings.fps);
}
sMusic.addEventListener('input', () => { settings.music = +sMusic.value; audio.apply(); saveSettings(); });
sSfx.addEventListener('input', () => { settings.sfx = +sSfx.value; audio.apply(); saveSettings(); });
root.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => { click(); settings.quality = b.dataset.q; applyQuality(); saveSettings(); syncSettings(); }));
root.querySelectorAll('[data-fps]').forEach((b) => b.addEventListener('click', () => { click(); settings.fps = b.dataset.fps === '1'; saveSettings(); syncSettings(); }));
let settingsBack = null;
$('#settings [data-act="back"]').addEventListener('click', () => { click(); show($('#settings'), false); settingsBack && settingsBack(); });

/* pause */
let pauseHandler = null;
$('#menuBtn').addEventListener('click', (e) => { e.stopPropagation(); click(); pauseHandler && pauseHandler('open'); });
root.querySelectorAll('#pause button').forEach((b) => b.addEventListener('click', () => { click(); pauseHandler && pauseHandler(b.dataset.act); }));
let endHandler = null;
root.querySelectorAll('#end button').forEach((b) => b.addEventListener('click', () => { click(); endHandler && endHandler(b.dataset.act); }));

/* shop */
let shopBuy = null;
$('#shop [data-close]').addEventListener('click', () => { click(); ui.closeShop(); });
let UPG = [];
function renderShop() {
  $('#shopCoins').textContent = save.coins;
  $('#shopGrid').innerHTML = UPG.map((u) => {
    const owned = !!save.owned[u.id], locked = u.req && !save.owned[u.req];
    const afford = save.coins >= u.price;
    return `<button class="item ${owned ? 'owned' : ''} ${locked ? 'locked' : ''} ${!owned && !locked && afford ? 'afford' : ''}" data-buy="${u.id}" ${owned || locked ? 'disabled' : ''}>
      <span class="ic">${u.img ? `<img src="/icons/${u.img}.png" alt="" draggable="false">` : u.icon}</span><span class="nm">${u.name}</span><span class="ds">${locked ? 'Unlock the previous bag first' : u.desc}</span>
      <span class="pr">${owned ? 'Owned ✓' : `<span class="coin-i"></span>${u.price}`}</span></button>`;
  }).join('');
  root.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => { if (shopBuy && shopBuy(b.dataset.buy)) { renderShop(); } }));
}

/* confirm */
let cfCb = null;
root.querySelectorAll('[data-cf]').forEach((b) => b.addEventListener('click', () => { click(); show($('#confirm'), false); cfCb && cfCb(b.dataset.cf === 'yes'); }));

$('#bye').addEventListener('click', () => { show($('#bye'), false); });

export const ui = {
  setUpgrades(list) { UPG = list; },
  loading(p, tip) { $('#loading .load-bar i').style.width = `${Math.round(p * 100)}%`; if (tip) $('#loading .load-tip').textContent = tip; },
  hideLoading() { show($('#loading'), false); },
  menu(v, handler) {
    show($('#menu'), v);
    if (handler) menuHandler = handler;
    if (v) {
      $('#menu [data-act="continue"]').style.display = save.started ? '' : 'none';
      menuSel = 0; requestAnimationFrame(placeCursor);
      $('.menu-keys').style.display = isTouch ? 'none' : '';
    }
  },
  settings(onBack) { settingsBack = onBack; syncSettings(); show($('#settings'), true); },
  pause(v, handler) { if (handler) pauseHandler = handler; show($('#pause'), v); },
  onPause(handler) { pauseHandler = handler; },
  confirm(title, text, cb) { $('#cfTitle').textContent = title; $('#cfText').textContent = text; cfCb = cb; show($('#confirm'), true); },
  end(stats, handler) {
    endHandler = handler;
    const m = Math.floor(stats.time / 60), s = Math.floor(stats.time % 60);
    $('#endStats').innerHTML = `<div><b>${m}:${String(s).padStart(2, '0')}</b><span>time</span></div><div><b>${stats.plucked}</b><span>grass plucked</span></div><div><b>+${stats.bonus}</b><span>bonus coins</span></div>`;
    show($('#end'), true);
  },
  hideEnd() { show($('#end'), false); },
  bye() { show($('#bye'), true); },
  hud(mode) {
    const h = $('#hud');
    h.className = mode === 'none' ? '' : 'show mode-' + mode;
    if (mode !== 'drive') ui.navArrow(null);
  },
  objective(text) { timed('obj', $('#objective'), 6, text); },
  hint(text, secs = 5) { timed('hint', $('#hint'), secs, text); },
  toast(text) { const t = $('#toast'); t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop'); timed('toast', t, 2.2, text); },
  caption(text, secs) { timed('cap', $('#caption'), secs, text); },
  subtitle(text, secs) { timed('sub', $('#subtitle'), secs, text); },
  letterbox(v) { root.classList.toggle('lbx', v); show($('#skip'), false); },
  showSkip() { timed('skip', $('#skip'), 3); },
  fade(to, secs = 0.5) { const f = $('#fade'); f.style.transition = `opacity ${secs}s ease`; f.style.opacity = to; },
  shake() { document.body.classList.remove('shake'); void document.body.offsetWidth; document.body.classList.add('shake'); },
  setCoins(n) { $('#coins').textContent = n; $('#shopCoins').textContent = n; if ($('#shop').classList.contains('show')) renderShop(); },
  setBag(n, cap) { $('#bag').textContent = `${n}/${cap}`; $('.pill.bag').classList.toggle('full', n >= cap); },
  bagPulse() { const b = $('.pill.bag'); b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse'); },
  coinBurst(n) {
    const c = $('.pill.coins'); c.classList.remove('pulse'); void c.offsetWidth; c.classList.add('pulse');
    for (let i = 0; i < Math.min(14, 3 + n / 5); i++) {
      const d = document.createElement('div'); d.className = 'fly-coin coin-i';
      d.style.left = `${45 + Math.random() * 10}%`; d.style.top = `${55 + Math.random() * 10}%`;
      d.style.animationDelay = `${i * 0.05}s`;
      root.appendChild(d); setTimeout(() => d.remove(), 1400);
    }
  },
  detector(v) { $('.pill.det').style.display = v ? '' : 'none'; },
  detectorLevel(v) { const i = $('.det-bar i'); i.style.width = `${Math.round(v * 100)}%`; i.style.background = `hsl(${Math.round(v * 120)}, 80%, 50%)`; },
  openShop(buy) { shopBuy = buy; renderShop(); show($('#shop'), true); audio.play('click', { vol: 0.6 }); },
  closeShop() { show($('#shop'), false); },
  navArrow(rel, dist) {
    const n = $('#nav');
    if (rel === null || rel === undefined) { show(n, false); return; }
    show(n, true);
    n.querySelector('.arrow').style.transform = `rotate(${-rel * 180 / Math.PI - 90}deg)`;
    n.querySelector('.dist').textContent = `${Math.round(dist)} m`;
  },
  fps(v) { $('#fps').textContent = v; },
  clearTexts() { for (const id of ['#hint', '#toast', '#objective', '#subtitle', '#caption']) show($(id), false); },
};
