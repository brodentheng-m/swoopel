// Hangarle — UI, render loop, input, sound. All game logic lives in physics.js.
import * as THREE from '../vendor/three.module.min.js';
import {
  genDay, createSim, startState, PLANE, wrapAngle, formatTime, shareText,
  dateKeyLocal, dayNumberFromKey, keyFromDayNumber,
} from './physics.js';
import { buildWorld } from './world.js';

// ---------- tiny persistent store ----------
const STORE_KEY = 'hangarle.v1';
function loadStore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* ignore */ }
  return { pilotId: null, sound: true, results: {} };
}
function saveStore() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* ignore */ }
}
let store = loadStore();
if (!store.pilotId) {
  store.pilotId = Math.floor(1000 + Math.random() * 9000).toString();
  saveStore();
}
if (typeof store.sound !== 'boolean') store.sound = true;
if (!store.results) store.results = {};

// ---------- dom ----------
const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const menuEl = $('menu');
const hudEl = $('hud');
const resultEl = $('result');
const modalEl = $('modal');
const pastEl = $('past');
const touchEl = $('touch');

// ---------- renderer / camera ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.5, 12000);

function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);

// ---------- game state ----------
const todayKey = dateKeyLocal();
const todayNum = dayNumberFromKey(todayKey);
let currentKey = todayKey;
let day = genDay(currentKey);
let world = buildWorld(day);
let sim = createSim(day, startState(day));
let mode = 'menu'; // menu | flying | result
let attempts = 0;
let lastResult = null;
let camMode = 0; // 0 chase, 1 wide
let clock = 0;
const camPos = new THREE.Vector3(0, 130, 100);
const camLook = new THREE.Vector3(0, 120, 40);

function loadDay(key) {
  currentKey = key;
  day = genDay(key);
  world = buildWorld(day);
  sim = createSim(day, startState(day));
  resetFlightState();
  renderMenuInfo();
}

function resetFlightState() {
  attempts = 0;
  lastResult = null;
  sim = createSim(day, startState(day));
  camMode = 0;
  touchEl.classList.add('hidden');
}

function isToday() { return currentKey === todayKey; }

function renderMenuInfo() {
  $('pilot-id').textContent = store.pilotId;
  $('sound-toggle').textContent = store.sound ? 'SOUND ON' : 'SOUND OFF';
  $('menu-date').textContent = formatDateLabel(currentKey);
  $('menu-place').textContent = day.name;
  const courseLen = Math.round(Math.hypot(day.rings[day.rings.length - 1].x - day.start.x, day.rings[day.rings.length - 1].z - day.start.z));
  $('menu-sub').textContent = `${isToday() ? 'Course' : 'Past course'} #${day.dayNum} · ${day.rings.length} rings · ${Math.round(courseLen)} m`;
  const rec = store.results[currentKey];
  const best = rec && rec.best;
  $('menu-best').textContent = best
    ? `Today's best: ${formatTime(best.time)} (${best.rings}/${day.rings.length} rings)`
    : 'No flight logged today yet';
  $('fly-btn').textContent = isToday() ? 'FLY NOW' : 'FLY PAST COURSE';
}

function formatDateLabel(key) {
  const [y, m, d] = key.split('-').map(Number);
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return `${months[m - 1]} ${d}`;
}

// ---------- countdown ----------
function tickCountdown() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0);
  let ms = Math.max(0, next - now);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  $('menu-countdown').textContent = `${h}H ${m}M`;
  // if the local date rolled over while sitting on the menu, swap to the new day
  if (mode === 'menu' && isToday()) {
    const k = dateKeyLocal();
    if (k !== currentKey) {
      currentKey = k;
      day = genDay(k);
      world = buildWorld(day);
      sim = createSim(day, startState(day));
      renderMenuInfo();
    }
  }
}
setInterval(tickCountdown, 1000);
tickCountdown();

// ---------- sound (tiny synth, no assets) ----------
let audio = null;
let engineOsc = null, engineGain = null;
function initAudio() {
  if (audio) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    audio = new AC();
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 480;
    engineOsc = audio.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 70;
    engineGain = audio.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(filter).connect(engineGain).connect(audio.destination);
    engineOsc.start();
  } catch (e) { audio = null; }
}
function soundEngine(throttle, speed) {
  if (!audio || !engineGain) return;
  const on = store.sound && mode === 'flying' && !sim.state.crashed;
  const target = on ? 0.028 + throttle * 0.035 : 0;
  engineGain.gain.value += (target - engineGain.gain.value) * 0.1;
  engineOsc.frequency.value = 58 + throttle * 95 + speed * 0.35;
}
function blip(freq, dur, type, vol) {
  if (!audio || !store.sound) return;
  try {
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = type || 'sine';
    o.frequency.value = freq;
    g.gain.value = vol || 0.08;
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + dur);
  } catch (e) { /* ignore */ }
}
function soundRing() { blip(760, 0.16, 'sine', 0.09); setTimeout(() => blip(1140, 0.18, 'sine', 0.08), 70); }
function soundCrash() { blip(70, 0.5, 'sine', 0.16); }
function soundFinish() { [660, 880, 1320].forEach((f, i) => setTimeout(() => blip(f, 0.2, 'triangle', 0.09), i * 110)); }

// ---------- input ----------
const keys = new Set();
const touchKeys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
  keys.add(k);
  if (k === 'Escape') { closeModals(); if (mode === 'flying') goMenu(); }
  if (mode === 'flying') {
    if (k === 'KeyR') restartFlight();
    if (k === 'KeyC') camMode = (camMode + 1) % 2;
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

const touchMap = {
  rollLeft: 'KeyA', rollRight: 'KeyD', pitchUp: 'ArrowUp', pitchDown: 'ArrowDown',
  thrUp: 'KeyW', thrDown: 'KeyS',
};
for (const btn of document.querySelectorAll('#touch button')) {
  const code = touchMap[btn.dataset.key];
  const down = (e) => { e.preventDefault(); touchKeys.add(code); };
  const up = (e) => { e.preventDefault(); touchKeys.delete(code); };
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('pointerleave', up);
}
function keyOn(code) { return keys.has(code) || touchKeys.has(code); }
function readInput() {
  return {
    pitch: (keyOn('ArrowUp') ? 1 : 0) + (keyOn('ArrowDown') ? -1 : 0),
    roll: (keyOn('KeyD') || keyOn('ArrowRight') ? 1 : 0) + (keyOn('KeyA') || keyOn('ArrowLeft') ? -1 : 0),
    throttle: (keyOn('KeyW') ? 1 : 0) + (keyOn('KeyS') ? -1 : 0),
  };
}

// ---------- flow ----------
function startFlight() {
  sim = createSim(day, startState(day));
  mode = 'flying';
  attempts += 1;
  lastResult = null;
  camMode = 0;
  menuEl.classList.add('hidden');
  hudEl.classList.remove('hidden');
  resultEl.classList.add('hidden');
  touchEl.classList.toggle('hidden', !matchMedia('(pointer: coarse)').matches);
  $('hud-title').textContent = `HANGARLE #${day.dayNum}`;
  $('hud-place').textContent = day.name;
  $('hud-hint').textContent = 'FLY THROUGH THE RINGS';
  if (store.sound) initAudio();
  if (audio && audio.state === 'suspended') audio.resume().catch(() => {});
}
function restartFlight() {
  sim = createSim(day, startState(day));
  attempts += 1;
  lastResult = null;
  $('hud-hint').textContent = 'FLY THROUGH THE RINGS';
  $('result').classList.add('hidden');
  resultEl.classList.add('hidden');
  mode = 'flying';
}
function goMenu() {
  mode = 'menu';
  resetFlightState();
  hudEl.classList.add('hidden');
  resultEl.classList.add('hidden');
  menuEl.classList.remove('hidden');
  renderMenuInfo();
}

function finishFlight() {
  mode = 'result';
  const s = sim.state;
  const result = {
    dateKey: currentKey,
    dayNum: day.dayNum,
    name: day.name,
    time: s.elapsed,
    rings: s.ringIdx,
    total: day.rings.length,
    crashed: s.crashed,
    crashReason: s.crashReason,
  };
  lastResult = result;
  // persist best for this day
  const rec = store.results[currentKey] || (store.results[currentKey] = { best: null });
  if (!s.crashed && (!rec.best || result.time < rec.best.time)) {
    rec.best = { time: result.time, rings: result.rings };
  }
  saveStore();

  $('result-kicker').textContent = s.crashed ? 'ATTEMPT FAILED' : 'COURSE COMPLETE';
  $('result-title').textContent = s.crashed ? 'CRASHED' : formatTime(result.time);
  $('result-blurb').textContent = s.crashed ? result.crashReason : `${result.rings}/${result.total} rings · ${day.name}`;
  const rows = [
    ['Rings', `${result.rings}/${result.total}`],
    ['Attempts', String(attempts)],
    ['Best today', rec.best ? formatTime(rec.best.time) : '—'],
  ];
  $('result-metrics').innerHTML = rows
    .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`)
    .join('');
  resultEl.classList.remove('hidden');
}

// ---------- share ----------
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }
}

// ---------- wiring ----------
$('fly-btn').addEventListener('click', startFlight);
$('again-btn').addEventListener('click', restartFlight);
$('result-menu').addEventListener('click', goMenu);
$('hud-menu').addEventListener('click', goMenu);
$('sound-toggle').addEventListener('click', () => {
  store.sound = !store.sound;
  saveStore();
  $('sound-toggle').textContent = store.sound ? 'SOUND ON' : 'SOUND OFF';
  if (store.sound) { initAudio(); if (audio && audio.state === 'suspended') audio.resume().catch(() => {}); }
});
$('share-btn').addEventListener('click', async () => {
  if (!lastResult) return;
  const ok = await copyText(shareText(lastResult));
  $('share-btn').textContent = ok ? 'COPIED TO CLIPBOARD' : 'COPY FAILED';
  setTimeout(() => { $('share-btn').textContent = 'SHARE RESULT'; }, 1600);
});

// info pages
const PAGES = {
  howto: {
    title: 'HOW TO PLAY',
    html: `
      <p><b>Hangarle</b> gives everyone the same short course once a day: six orange rings strung through the sky over a low-poly valley. Fly the plane through all six as fast as you can.</p>
      <h3>Controls</h3>
      <ul>
        <li><kbd>W</kbd> / <kbd>S</kbd> — throttle up / down</li>
        <li><kbd>↑</kbd> / <kbd>↓</kbd> — pitch (climb / descend)</li>
        <li><kbd>A</kbd> / <kbd>D</kbd> — bank left / right. The plane turns because it is banked; let go and the wings level.</li>
        <li><kbd>R</kbd> — restart the course · <kbd>C</kbd> — camera · <kbd>Esc</kbd> — menu</li>
      </ul>
      <h3>Tips</h3>
      <ul>
        <li>The next ring is bright orange and pulses; passed rings fade teal.</li>
        <li>Bank gently — a steep bank turns fast and loses height.</li>
        <li>Keep throttle up: below stall speed the nose drops and you sink.</li>
        <li>Watch the HUD hint at the bottom for the direction and distance to the next ring.</li>
      </ul>
      <p>Touch devices get on-screen buttons automatically.</p>`,
  },
  about: {
    title: 'ABOUT HANGARLE',
    html: `
      <p><b>Hangarle</b> is a small, original daily browser game: one new procedurally generated course every day at local midnight, the same course for everyone. No account, no downloads, no app store.</p>
      <p>Everything you see in the game — the plane, terrain, airport, rings, sky and sound — is built from code and basic shapes; there are no third-party game assets.</p>
      <p>Hangarle is an independent project. It is not affiliated with, sponsored by, or endorsed by any other game, airline, aircraft manufacturer, airport or aviation authority. All place names are fictional. The aircraft and flight model are arcade approximations, not real performance data.</p>
      <p>Fonts: Bebas Neue and Inter, used under the SIL Open Font License. 3D renderer: three.js, MIT License.</p>`,
  },
  privacy: {
    title: 'PRIVACY',
    html: `
      <p>Hangarle is a static web page and respects your privacy by design:</p>
      <ul>
        <li>No accounts, no sign-up, no email.</li>
        <li>No advertising, no analytics, no tracking scripts, no third-party embeds.</li>
        <li>No cookies.</li>
      </ul>
      <p>Your pilot number, sound preference and best times are stored only in your browser's local storage on your own device. They are never sent anywhere by the game, and you can clear them at any time from your browser settings.</p>
      <p>Like any website, the server that hosts the page may keep standard access logs (such as IP address, user agent and time of request) for security and reliability. Those logs are not used to build profiles.</p>`,
  },
  terms: {
    title: 'TERMS OF USE',
    html: `
      <p>Hangarle is provided free of charge for personal entertainment, "as is" and without warranties of any kind.</p>
      <ul>
        <li>Play it for fun. It is a game, not a flight-training tool, and nothing in it is aviation advice or real flight data.</li>
        <li>All aircraft, airports and place names are fictional; any resemblance to real ones is coincidental.</li>
        <li>Please do not redistribute modified copies claiming to be the official Hangarle, or attempt to break the site for other players.</li>
        <li>The game, its code, and its visuals are original work; font and renderer components are used under their respective open-source licenses (SIL OFL and MIT).</li>
      </ul>
      <p>Scores and times are for fun and live in your own browser. There is no prize, and no guarantee that a score will be preserved.</p>`,
  },
};

let lastOpen = null;
function openPage(id) {
  const p = PAGES[id];
  if (!p) return;
  lastOpen = modalEl;
  $('modal-title').textContent = p.title;
  $('modal-body').innerHTML = p.html;
  modalEl.classList.remove('hidden');
}
for (const el of document.querySelectorAll('[data-open]')) {
  el.addEventListener('click', (e) => {
    e.preventDefault();
    openPage(el.dataset.open);
  });
}
$('howto-btn').addEventListener('click', () => openPage('howto'));
$('modal-close').addEventListener('click', () => modalEl.classList.add('hidden'));
modalEl.addEventListener('click', (e) => { if (e.target === modalEl) modalEl.classList.add('hidden'); });

// past days
function openPast() {
  const list = $('past-list');
  list.innerHTML = '';
  const start = Math.max(1, todayNum);
  for (let n = start; n >= Math.max(1, start - 13); n--) {
    const key = keyFromDayNumber(n);
    const d = genDay(key);
    const rec = store.results[key];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'past-item' + (key === todayKey ? ' today' : '');
    const status = rec && rec.best ? formatTime(rec.best.time) : key === todayKey ? 'TODAY' : 'PLAY';
    btn.innerHTML = `<span><b>#${d.dayNum} · ${d.name}</b><small>${formatDateLabel(key)} · ${key === todayKey ? 'Today' : 'Past course'}</small></span><span>${status}</span>`;
    btn.addEventListener('click', () => {
      pastEl.classList.add('hidden');
      loadDay(key);
      goMenu();
    });
    list.appendChild(btn);
  }
  pastEl.classList.remove('hidden');
}
$('past-btn').addEventListener('click', openPast);
$('past-close').addEventListener('click', () => pastEl.classList.add('hidden'));
pastEl.addEventListener('click', (e) => { if (e.target === pastEl) pastEl.classList.add('hidden'); });

function closeModals() {
  modalEl.classList.add('hidden');
  pastEl.classList.add('hidden');
}

// ---------- HUD ----------
function updateHud() {
  const s = sim.state;
  $('hud-rings').textContent = `${s.ringIdx}/${day.rings.length}`;
  $('hud-time').textContent = formatTime(s.elapsed);
  $('hud-speed').textContent = `${Math.round(s.speed * 1.94384)} KT`;
  $('hud-alt').textContent = `${Math.round(s.y * 3.28084)} FT`;
  const ring = day.rings[s.ringIdx];
  if (ring) {
    const dx = ring.x - s.x;
    const dz = ring.z - s.z;
    const dist = Math.hypot(dx, dz);
    const bearing = Math.atan2(dx, -dz);
    const off = wrapAngle(bearing - s.heading) * (180 / Math.PI);
    const dir = Math.abs(off) < 12 ? 'AHEAD' : `${off > 0 ? 'RIGHT' : 'LEFT'} ${Math.round(Math.abs(off))}°`;
    $('hud-hint').textContent = dist < 70
      ? 'THROUGH THE RING!'
      : `RING ${s.ringIdx + 1} · ${dir} · ${Math.round(dist)} M`;
  } else {
    $('hud-hint').textContent = '';
  }
}

// ---------- camera ----------
function updateCamera(dt) {
  const s = sim.state;
  const t = clock;
  if (mode === 'menu') {
    const c = { x: day.start.x, y: day.start.y, z: day.start.z };
    const ang = t * 0.16;
    const radius = 36;
    const targetPos = new THREE.Vector3(c.x + Math.sin(ang) * radius, c.y + 7 + Math.sin(t * 0.22) * 2.5, c.z + Math.cos(ang) * radius);
    camPos.lerp(targetPos, 1 - Math.exp(-dt * 2.2));
    camLook.lerp(new THREE.Vector3(c.x, c.y + 1, c.z), 1 - Math.exp(-dt * 3));
  } else {
    const fwdX = Math.sin(s.heading);
    const fwdZ = -Math.cos(s.heading);
    const wide = camMode === 1;
    const back = wide ? 34 : 17;
    const up = wide ? 14 : 6.5;
    const targetPos = new THREE.Vector3(
      s.x - fwdX * back - s.bank * 6 * (wide ? 0 : 1),
      s.y + up,
      s.z - fwdZ * back
    );
    camPos.lerp(targetPos, 1 - Math.exp(-dt * 4.5));
    camLook.lerp(new THREE.Vector3(s.x + fwdX * 10, s.y + 1.5, s.z + fwdZ * 10), 1 - Math.exp(-dt * 6));
  }
  camera.position.copy(camPos);
  camera.lookAt(camLook);
  world.sky.position.copy(camera.position);
}

// ---------- main loop ----------
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - lastT) / 1000));
  lastT = now;
  clock += dt;

  if (mode === 'flying') {
    if (sim.state.crashed || sim.state.finished) {
      // freeze one frame then show the card
      finishFlight();
    } else {
      sim.step(dt, readInput());
      processEvents();
    }
    updateHud();
  }

  // menu: keep the plane posed at the start of the course
  const viewState = sim.state;
  world.update(viewState, clock);
  updateCamera(dt);
  soundEngine(sim.state.throttle, sim.state.speed);
  renderer.render(world.scene, camera);
}

function processEvents() {
  const evs = sim.state.events;
  while (evs.length) {
    const ev = evs.shift();
    if (ev.type === 'ring') {
      soundRing();
      $('hud-rings').textContent = `${sim.state.ringIdx}/${day.rings.length}`;
    } else if (ev.type === 'crash') {
      soundCrash();
      finishFlight();
    } else if (ev.type === 'finished') {
      soundFinish();
      finishFlight();
    }
  }
}

// ---------- boot ----------
renderMenuInfo();
hudEl.classList.add('hidden');
const params = new URLSearchParams(location.search);
if (params.get('day')) {
  const k = params.get('day');
  if (/^\d{4}-\d{2}-\d{2}$/.test(k)) loadDay(k);
}
if (params.get('play')) {
  startFlight();
} else {
  menuEl.classList.remove('hidden');
  world.update(sim.state, clock);
}
requestAnimationFrame((t) => {
  lastT = t;
  requestAnimationFrame(frame);
});

// debug hook for automated checks
window.__hangarle = {
  get mode() { return mode; },
  get day() { return day; },
  get sim() { return sim; },
  start: startFlight,
  restart: restartFlight,
  menu: goMenu,
};
