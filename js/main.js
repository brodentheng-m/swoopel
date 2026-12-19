// Swoopel — UI, render loop, camera, input, sound. All game logic lives in physics.js.
import * as THREE from '../vendor/three.module.min.js';
import {
  genDay, createSim, startState, wrapAngle, formatTime, shareText,
  dateKeyLocal, dayNumberFromKey, keyFromDayNumber, minObstacleClearance,
} from './physics.js';
import { QUALITY_LEVELS, normalizeQuality, getQualityPreset } from './geo.js';
import { buildWorld } from './world.js';

// ---------- tiny persistent store ----------
const STORE_KEY = 'swoopel.v1';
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
if (typeof store.mouseFly !== 'boolean') store.mouseFly = false;
store.graphics = normalizeQuality(store.graphics);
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
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

function applyRendererQuality(preset) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatioCap));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = preset.shadows;
  renderer.shadowMap.needsUpdate = true;
}
applyRendererQuality(getQualityPreset(store.graphics));

const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.5, 12000);

function onResize() {
  const preset = getQualityPreset(store.graphics);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatioCap));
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
let world = buildWorld(day, store.graphics);
renderer.toneMappingExposure = world.theme.exposure;
let lastBuildMs = world.buildMs || 0;
let lastCalls = 0;
let lastTriangles = 0;
let avgFrameMs = 16.7;
let sim = createSim(day, startState(day));
let mode = 'menu'; // menu | flying | result
let attempts = 0;
let lastResult = null;
let camMode = 0; // 0 dynamic chase, 1 scenic high, 2 close wing-tail
let clock = 0;

const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const tmpTargetPos = new THREE.Vector3();
const tmpTargetLook = new THREE.Vector3();
let camRoll = 0;

function computeMenuCam(t, outPos, outLook) {
  const hp = world.heroPos;
  const mobile = window.innerWidth / Math.max(1, window.innerHeight) <= 1.02;
  const driftX = Math.sin(t * 0.28) * 1.1;
  const driftY = Math.cos(t * 0.34) * 0.55;
  if (mobile) {
    // Portrait: pull back & center horizontally so full wingspan sits cleanly in upper half above bottom sheet
    outPos.set(hp.x - 4.5 + driftX, hp.y + 6.4 + driftY, hp.z + 29.0);
    outLook.set(hp.x + 1.2, hp.y - 6.8, hp.z - 22.0);
  } else {
    // Desktop: hero plane centered in right open window, clear of left cream card, runway grounded below
    outPos.set(hp.x - 12.2 + driftX, hp.y + 5.2 + driftY, hp.z + 20.5);
    outLook.set(hp.x - 1.2, hp.y - 2.6, hp.z - 24.0);
  }
}

function snapCameraForMode() {
  if (mode === 'menu') {
    computeMenuCam(clock, camPos, camLook);
    camera.fov = window.innerWidth / Math.max(1, window.innerHeight) <= 1.02 ? 56 : 51;
    camera.updateProjectionMatrix();
    camRoll = 0;
  } else {
    const s = sim.state;
    const fwdX = Math.sin(s.heading);
    const fwdZ = -Math.cos(s.heading);
    camPos.set(s.x - fwdX * 19, s.y + 6.8, s.z - fwdZ * 19);
    camLook.set(s.x + fwdX * 14, s.y + 1.2, s.z + fwdZ * 14);
    camera.fov = 57;
    camera.updateProjectionMatrix();
    camRoll = 0;
  }
}

function swapWorld(newDay) {
  if (world && world.dispose) world.dispose();
  world = buildWorld(newDay, store.graphics);
  lastBuildMs = world.buildMs || 0;
  renderer.toneMappingExposure = world.theme.exposure;
}

function renderGraphicsBtn() {
  const gfxBtn = $('graphics-toggle');
  if (!gfxBtn) return;
  const preset = getQualityPreset(store.graphics);
  gfxBtn.textContent = `GRAPHICS ${preset.label}`;
}

function setGraphics(level) {
  const next = normalizeQuality(level);
  store.graphics = next;
  saveStore();
  const preset = getQualityPreset(next);
  applyRendererQuality(preset);
  renderGraphicsBtn();
  swapWorld(day);
  if (mode === 'flying') {
    world.plane.resetTrails(sim.state.x, sim.state.y, sim.state.z);
  }
  world.update(sim.state, clock, 1 / 60, mode === 'menu');
  updateCamera(1 / 60);
  renderer.render(world.scene, camera);
  lastCalls = renderer.info.render.calls;
  lastTriangles = renderer.info.render.triangles;
  return next;
}

function loadDay(key) {
  currentKey = key;
  day = genDay(key);
  swapWorld(day);
  sim = createSim(day, startState(day));
  resetFlightState();
  renderMenuInfo();
  snapCameraForMode();
}

function resetFlightState() {
  attempts = 0;
  lastResult = null;
  sim = createSim(day, startState(day));
  camMode = 0;
  touchEl.classList.add('hidden');
  world.plane.resetTrails(sim.state.x, sim.state.y, sim.state.z);
}

function isToday() { return currentKey === todayKey; }

function renderMenuInfo() {
  $('pilot-id').textContent = store.pilotId;
  const soundBtn = $('sound-toggle');
  soundBtn.textContent = store.sound ? 'SOUND ON' : 'SOUND OFF';
  soundBtn.classList.toggle('muted', !store.sound);
  renderGraphicsBtn();
  $('menu-date').textContent = formatDateLabel(currentKey);
  $('menu-place').textContent = day.name;
  const lastRing = day.rings[day.rings.length - 1];
  const courseLen = Math.round(Math.hypot(lastRing.x - day.start.x, lastRing.z - day.start.z));
  $('menu-sub').textContent = `${isToday() ? 'Course' : 'Past course'} #${day.dayNum} · ${day.rings.length} rings · ${courseLen} m`;
  const rec = store.results[currentKey];
  const best = rec && rec.best;
  const bestEl = $('menu-best');
  bestEl.textContent = best
    ? `Today's best: ${formatTime(best.time)} (${best.rings}/${day.rings.length} rings)`
    : 'No flight logged today yet';
  bestEl.classList.toggle('has-best', !!best);
  $('fly-btn').textContent = isToday() ? 'FLY NOW' : 'FLY PAST COURSE';
}

function formatDateLabel(key) {
  const [, m, d] = key.split('-').map(Number);
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return `${months[m - 1]} ${d}`;
}

// ---------- countdown ----------
function tickCountdown() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0);
  const ms = Math.max(0, next - now);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  $('menu-countdown').textContent = `${h}H ${m}M`;
  if (mode === 'menu' && isToday()) {
    const k = dateKeyLocal();
    if (k !== currentKey) {
      currentKey = k;
      day = genDay(k);
      swapWorld(day);
      sim = createSim(day, startState(day));
      renderMenuInfo();
      snapCameraForMode();
    }
  }
}
setInterval(tickCountdown, 1000);
tickCountdown();

// ---------- sound (clean WebAudio synth, zero assets) ----------
let audio = null;
let engineOsc = null, engineSub = null, engineGain = null;
function initAudio() {
  if (audio) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    audio = new AC();
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;

    engineOsc = audio.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 68;

    engineSub = audio.createOscillator();
    engineSub.type = 'triangle';
    engineSub.frequency.value = 34;

    engineGain = audio.createGain();
    engineGain.gain.value = 0;

    engineOsc.connect(filter);
    engineSub.connect(filter);
    filter.connect(engineGain).connect(audio.destination);
    engineOsc.start();
    engineSub.start();
  } catch (e) { audio = null; }
}
function soundEngine(throttle, speed) {
  if (!audio || !engineGain) return;
  const on = store.sound && mode === 'flying' && !sim.state.crashed;
  const target = on ? 0.024 + throttle * 0.032 : 0;
  engineGain.gain.value += (target - engineGain.gain.value) * 0.1;
  const freq = 56 + throttle * 88 + speed * 0.34;
  engineOsc.frequency.value = freq;
  if (engineSub) engineSub.frequency.value = freq * 0.5;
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
function soundRing() {
  blip(740, 0.16, 'triangle', 0.085);
  setTimeout(() => blip(1108, 0.20, 'sine', 0.08), 65);
}
function soundCrash() {
  blip(82, 0.45, 'sawtooth', 0.11);
  blip(54, 0.55, 'sine', 0.14);
}
function soundFinish() {
  [587.3, 739.9, 880, 1174.6].forEach((f, i) => setTimeout(() => blip(f, 0.24, 'triangle', 0.085), i * 95));
}

// ---------- input ----------
const keys = new Set();
const touchKeys = new Set();
// mouse fly mode: pointer position relative to screen centre acts as a virtual stick
const mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2, armed: false, ax: 0, ay: 0 };
function centerMouse() {
  mouse.x = window.innerWidth / 2;
  mouse.y = window.innerHeight / 2;
  mouse.armed = false;
  mouse.ax = mouse.x;
  mouse.ay = mouse.y;
}
window.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return;
  if (!store.mouseFly) return;
  if (!mouse.armed) {
    // ignore the jump from where the toggle button was clicked until the pointer really moves
    if (Math.hypot(e.clientX - mouse.ax, e.clientY - mouse.ay) < 10) return;
    mouse.armed = true;
  }
  mouse.x = e.clientX;
  mouse.y = e.clientY;
});
window.addEventListener('wheel', (e) => {
  if (!store.mouseFly || mode !== 'flying') return;
  e.preventDefault();
  const next = Math.max(0, Math.min(1, sim.state.throttleTarget - Math.sign(e.deltaY) * 0.085));
  sim.state.throttleTarget = next;
  sim.state.throttle = next;
}, { passive: false });
function mouseStick() {
  if (!store.mouseFly) return { x: 0, y: 0 };
  const nx = (mouse.x - window.innerWidth / 2) / (window.innerWidth * 0.30);
  const ny = (window.innerHeight / 2 - mouse.y) / (window.innerHeight * 0.30);
  const dz = (v) => {
    const c = Math.max(-1, Math.min(1, v));
    if (Math.abs(c) < 0.08) return 0;
    return Math.sign(c) * (Math.abs(c) - 0.08) / 0.92;
  };
  return { x: dz(nx), y: dz(ny) };
}
function refreshMouseFlyUi() {
  const btn = $('hud-mouse');
  if (btn) {
    btn.classList.toggle('on', !!store.mouseFly);
    btn.setAttribute('aria-pressed', store.mouseFly ? 'true' : 'false');
  }
  document.body.classList.toggle('mouse-fly', !!store.mouseFly);
}
function toggleMouseFly() {
  store.mouseFly = !store.mouseFly;
  saveStore();
  centerMouse();
  refreshMouseFlyUi();
}
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
  keys.add(k);
  if (k === 'Escape') { closeModals(); if (mode === 'flying') goMenu(); }
  if (k === 'KeyM') toggleMouseFly();
  if (mode === 'flying') {
    if (k === 'KeyR') restartFlight();
    if (k === 'KeyC') camMode = (camMode + 1) % 3;
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

const touchMap = {
  rollLeft: 'KeyA', rollRight: 'KeyD', pitchUp: 'ArrowUp', pitchDown: 'ArrowDown',
  thrUp: 'KeyE', thrDown: 'KeyQ',
};
for (const btn of document.querySelectorAll('#touch button')) {
  const code = touchMap[btn.dataset.key];
  const down = (e) => { e.preventDefault(); touchKeys.add(code); btn.classList.add('active'); };
  const up = (e) => { e.preventDefault(); touchKeys.delete(code); btn.classList.remove('active'); };
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('pointerleave', up);
}
function keyOn(code) { return keys.has(code) || touchKeys.has(code); }
function readInput() {
  let pitch = (keyOn('ArrowUp') ? 1 : 0) + (keyOn('ArrowDown') ? -1 : 0);
  let roll = (keyOn('KeyD') || keyOn('ArrowRight') ? 1 : 0) + (keyOn('KeyA') || keyOn('ArrowLeft') ? -1 : 0);
  const throttle = (keyOn('KeyE') ? 1 : 0) + (keyOn('KeyQ') ? -1 : 0);
  if (store.mouseFly && mode === 'flying') {
    const st = mouseStick();
    roll = Math.max(-1, Math.min(1, roll + st.x));
    pitch = Math.max(-1, Math.min(1, pitch + st.y));
  }
  return { pitch, roll, throttle };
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
  $('hud-title').textContent = `SWOOPEL #${day.dayNum}`;
  $('hud-place').textContent = day.name;
  $('hud-hint').textContent = 'FLY THROUGH THE RINGS';
  world.plane.resetTrails(sim.state.x, sim.state.y, sim.state.z);
  snapCameraForMode();
  if (store.mouseFly) centerMouse();
  if (store.sound) initAudio();
  if (audio && audio.state === 'suspended') audio.resume().catch(() => {});
}

function restartFlight() {
  sim = createSim(day, startState(day));
  attempts += 1;
  lastResult = null;
  $('hud-hint').textContent = 'FLY THROUGH THE RINGS';
  resultEl.classList.add('hidden');
  mode = 'flying';
  world.plane.resetTrails(sim.state.x, sim.state.y, sim.state.z);
  snapCameraForMode();
  if (store.mouseFly) centerMouse();
}

function goMenu() {
  mode = 'menu';
  resetFlightState();
  hudEl.classList.add('hidden');
  resultEl.classList.add('hidden');
  menuEl.classList.remove('hidden');
  renderMenuInfo();
  snapCameraForMode();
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
  const rec = store.results[currentKey] || (store.results[currentKey] = { best: null });
  const isNewBest = !s.crashed && (!rec.best || result.time < rec.best.time);
  if (isNewBest) {
    rec.best = { time: result.time, rings: result.rings };
  }
  saveStore();

  const resultCard = resultEl.querySelector('.result-card');
  if (resultCard) {
    resultCard.classList.toggle('is-crash', s.crashed);
    resultCard.classList.toggle('is-best', isNewBest);
  }
  $('result-kicker').textContent = s.crashed ? 'ATTEMPT FAILED' : (isNewBest ? 'NEW BEST TIME' : 'COURSE COMPLETE');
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
$('hud-mouse').addEventListener('click', toggleMouseFly);
refreshMouseFlyUi();
$('sound-toggle').addEventListener('click', () => {
  store.sound = !store.sound;
  saveStore();
  const btn = $('sound-toggle');
  btn.textContent = store.sound ? 'SOUND ON' : 'SOUND OFF';
  btn.classList.toggle('muted', !store.sound);
  if (store.sound) { initAudio(); if (audio && audio.state === 'suspended') audio.resume().catch(() => {}); }
});
const gfxToggleBtn = $('graphics-toggle');
if (gfxToggleBtn) {
  gfxToggleBtn.addEventListener('click', () => {
    const idx = QUALITY_LEVELS.indexOf(store.graphics);
    const next = QUALITY_LEVELS[(idx + 1) % QUALITY_LEVELS.length];
    setGraphics(next);
  });
}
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
      <p><b>Swoopel</b> gives everyone the same short course once a day: six coral-orange rings strung across a low-poly coastal archipelago. Fly through all six as fast as you can.</p>
      <h3>Controls</h3>
      <ul>
        <li><kbd>Q</kbd> / <kbd>E</kbd> — throttle down / up. Throttle is <b>persistent</b>: it stays right where you set it until you change it.</li>
        <li><kbd>↑</kbd> / <kbd>↓</kbd> — pitch nose up / down. Your pitch attitude holds when you release the key.</li>
        <li><kbd>A</kbd> / <kbd>D</kbd> — bank left / right. Wings do <b>not</b> auto-level: roll into a bank, release to hold the turn, then roll back level when lined up.</li>
        <li><kbd>R</kbd> — restart the course · <kbd>C</kbd> — cycle camera · <kbd>Esc</kbd> — menu</li>
        <li><kbd>M</kbd> — <b>mouse fly mode</b> (also the <b>MOUSE FLY</b> button in the HUD): pointer offset from screen centre acts as a roll/pitch stick, a centred pointer holds your current attitude, and the scroll wheel trims persistent throttle. Keyboard inputs still work on top.</li>
      </ul>
      <h3>Tips</h3>
      <ul>
        <li><b>Faster means wider turns</b>: high airspeed stretches your turn radius — ease off throttle with <kbd>Q</kbd> for tight gates and push <kbd>E</kbd> on straights.</li>
        <li><b>Watch your energy &amp; stall</b>: hard banks bleed airspeed and raise your stall speed. Too slow and lift collapses, the nose drops, and controls go mushy.</li>
        <li>The active ring glows bright coral with rotating brackets; passed rings turn mint-teal.</li>
        <li>Watch the bottom HUD pill for exact bearing and distance to the next ring.</li>
        <li><b>Spot the shortcut</b>: every day features coastal cliffs and rock formations — a narrow arch, stone bridge, or sea-stack gap through the rocks can shave seconds off the safe route if you line up cleanly.</li>
        <li>Use the <b>GRAPHICS</b> pill in the menu top bar to switch between High, Medium, and Low detail at any time.</li>
      </ul>
      <p>Touch devices automatically get on-screen flight pads.</p>`,
  },
  about: {
    title: 'ABOUT SWOOPEL',
    html: `
      <p><b>Swoopel</b> is a small, original daily browser game: one new procedurally generated course every day at local midnight, the same course for everyone. No account, no downloads, no app store.</p>
      <p>Everything you see in the game — the plane, archipelago, airfield, landmarks, rings, sky and sound — is built from code and original procedural geometry; there are no third-party game assets.</p>
      <p>Swoopel is an independent project. It is not affiliated with, sponsored by, or endorsed by any other game, airline, aircraft manufacturer, airport or aviation authority. All place names are fictional. The aircraft and flight model are arcade approximations, not real performance data.</p>
      <p>Fonts: Bebas Neue and Inter, used under the SIL Open Font License. 3D renderer: three.js, MIT License.</p>`,
  },
  privacy: {
    title: 'PRIVACY',
    html: `
      <p>Swoopel is a static web page and respects your privacy by design:</p>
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
      <p>Swoopel is provided free of charge for personal entertainment, "as is" and without warranties of any kind.</p>
      <ul>
        <li>Play it for fun. It is a game, not a flight-training tool, and nothing in it is aviation advice or real flight data.</li>
        <li>All aircraft, airports and place names are fictional; any resemblance to real ones is coincidental.</li>
        <li>Please do not redistribute modified copies claiming to be the official Swoopel, or attempt to break the site for other players.</li>
        <li>The game, its code, and its visuals are original work; font and renderer components are used under their respective open-source licenses (SIL OFL and MIT).</li>
      </ul>
      <p>Scores and times are for fun and live in your own browser. There is no prize, and no guarantee that a score will be preserved.</p>`,
  },
};

function openPage(id) {
  const p = PAGES[id];
  if (!p) return;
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
    btn.className = 'past-item' + (key === todayKey ? ' today' : '') + (key === currentKey ? ' active' : '');
    const status = rec && rec.best ? formatTime(rec.best.time) : key === todayKey ? 'TODAY' : 'PLAY';
    btn.innerHTML = `<span><b>#${d.dayNum} · ${d.name}</b><small>${formatDateLabel(key)} · ${key === todayKey ? 'Today' : 'Past course'}</small></span><span class="past-badge">${status}</span>`;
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
  const thrEl = $('hud-thr');
  if (thrEl) thrEl.textContent = `${Math.round(s.throttleTarget * 100)}%`;
  const ring = day.rings[s.ringIdx];
  const hintEl = $('hud-hint');
  if (s.stalled) {
    hintEl.textContent = 'STALL · NOSE DOWN / ADD THROTTLE';
    hintEl.classList.add('is-close');
  } else if (ring) {
    const dx = ring.x - s.x;
    const dz = ring.z - s.z;
    const dist = Math.hypot(dx, dz);
    const bearing = Math.atan2(dx, -dz);
    const off = wrapAngle(bearing - s.heading) * (180 / Math.PI);
    const dir = Math.abs(off) < 12 ? 'AHEAD' : `${off > 0 ? 'RIGHT' : 'LEFT'} ${Math.round(Math.abs(off))}°`;
    const close = dist < 70;
    hintEl.textContent = close
      ? 'THROUGH THE RING!'
      : `RING ${s.ringIdx + 1} · ${dir} · ${Math.round(dist)} M`;
    hintEl.classList.toggle('is-close', close);
  } else {
    hintEl.textContent = '';
    hintEl.classList.remove('is-close');
  }
}

function updateStick() {
  const el = $('stick');
  const dot = $('stick-dot');
  if (!el || !dot) return;
  const show = !!store.mouseFly && mode === 'flying' && !matchMedia('(pointer: coarse)').matches;
  el.classList.toggle('hidden', !show);
  if (show) {
    const st = mouseStick();
    dot.style.transform = `translate(${(st.x * 34).toFixed(1)}px, ${(-st.y * 34).toFixed(1)}px)`;
  }
}

// ---------- camera ----------
function updateCamera(dt) {
  const s = sim.state;
  const t = clock;
  const mobile = window.innerWidth / Math.max(1, window.innerHeight) <= 1.02;

  if (mode === 'menu') {
    computeMenuCam(t, tmpTargetPos, tmpTargetLook);
    camPos.lerp(tmpTargetPos, 1 - Math.exp(-dt * 3.2));
    camLook.lerp(tmpTargetLook, 1 - Math.exp(-dt * 3.6));
    const targetFov = mobile ? 56 : 51;
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-dt * 4));
    camera.updateProjectionMatrix();
    camRoll += (0 - camRoll) * (1 - Math.exp(-dt * 5));
  } else if (mode === 'result') {
    // Gentle celebratory orbit around the finished/crashed plane
    const ang = t * 0.25;
    const rad = 28;
    const px = world.plane.group.position.x;
    const py = world.plane.group.position.y;
    const pz = world.plane.group.position.z;
    tmpTargetPos.set(px + Math.sin(ang) * rad, Math.max(py + 7, 10), pz + Math.cos(ang) * rad);
    tmpTargetLook.set(px, py + 1.2, pz);
    camPos.lerp(tmpTargetPos, 1 - Math.exp(-dt * 2.5));
    camLook.lerp(tmpTargetLook, 1 - Math.exp(-dt * 3.2));
    camRoll += (0 - camRoll) * (1 - Math.exp(-dt * 4));
  } else {
    const fwdX = Math.sin(s.heading);
    const fwdZ = -Math.cos(s.heading);
    const rightX = Math.cos(s.heading);
    const rightZ = Math.sin(s.heading);

    // 3 curated flight cameras: 0 Chase, 1 Scenic High, 2 Close Action
    const back = camMode === 1 ? 36 : camMode === 2 ? 14 : 21.5;
    const up = camMode === 1 ? 15.5 : camMode === 2 ? 5.2 : 7.4;
    const bankShift = camMode === 1 ? 0 : -s.bank * 4.8;

    const minGround = Math.max(0, world.heightAt(s.x - fwdX * back, s.z - fwdZ * back)) + 4.5;
    tmpTargetPos.set(
      s.x - fwdX * back + rightX * bankShift,
      Math.max(minGround, s.y + up - s.pitch * 3.2),
      s.z - fwdZ * back + rightZ * bankShift
    );
    // Keep chase camera clear of rock arches, mesas, and sea stacks
    if (day.obstacles && day.obstacles.length) {
      const clear = minObstacleClearance(tmpTargetPos.x, tmpTargetPos.y, tmpTargetPos.z, day.obstacles);
      if (clear < 7.0) {
        const ax = s.x, ay = s.y + 3.5, az = s.z;
        for (let k = 1; k <= 5; k++) {
          const frac = k / 5;
          const cx = tmpTargetPos.x + (ax - tmpTargetPos.x) * frac;
          const cy = tmpTargetPos.y + (ay - tmpTargetPos.y) * frac;
          const cz = tmpTargetPos.z + (az - tmpTargetPos.z) * frac;
          if (minObstacleClearance(cx, cy, cz, day.obstacles) >= 6.5 || k === 5) {
            tmpTargetPos.set(cx, cy, cz);
            break;
          }
        }
      }
    }
    tmpTargetLook.set(
      s.x + fwdX * 18,
      s.y + 1.4 + s.pitch * 5.0,
      s.z + fwdZ * 18
    );

    camPos.lerp(tmpTargetPos, 1 - Math.exp(-dt * 5.8));
    camLook.lerp(tmpTargetLook, 1 - Math.exp(-dt * 7.2));

    // Dynamic speed FOV kick
    const speedFrac = Math.max(0, Math.min(1, (s.speed - 36) / 54));
    const baseFov = camMode === 1 ? 60 : camMode === 2 ? 55 : 56;
    const targetFov = baseFov + speedFrac * 9.5;
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-dt * 4.5));
    camera.updateProjectionMatrix();

    // Subtle banking roll feel
    const targetRoll = camMode === 1 ? 0 : -s.bank * 0.12;
    camRoll += (targetRoll - camRoll) * (1 - Math.exp(-dt * 5.5));
  }

  camera.position.copy(camPos);
  camera.up.set(Math.sin(camRoll), Math.cos(camRoll), 0);
  camera.lookAt(camLook);
  world.sky.position.copy(camera.position);
}

// ---------- main loop ----------
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const rawMs = now - lastT;
  if (rawMs > 0 && rawMs < 1000) {
    avgFrameMs += (rawMs - avgFrameMs) * 0.12;
  }
  const dt = Math.min(0.05, Math.max(0, rawMs / 1000));
  lastT = now;
  clock += dt;

  if (mode === 'flying') {
    if (sim.state.crashed || sim.state.finished) {
      finishFlight();
    } else {
      sim.step(dt, readInput());
      processEvents();
    }
    updateHud();
  }
  updateStick();

  world.update(sim.state, clock, dt, mode === 'menu');
  updateCamera(dt);
  soundEngine(sim.state.throttleLevel ?? sim.state.throttle, sim.state.speed);
  renderer.render(world.scene, camera);
  lastCalls = renderer.info.render.calls;
  lastTriangles = renderer.info.render.triangles;
}

function processEvents() {
  const evs = sim.state.events;
  while (evs.length) {
    const ev = evs.shift();
    if (ev.type === 'ring') {
      soundRing();
      $('hud-rings').textContent = `${sim.state.ringIdx}/${day.rings.length}`;
      const statEl = $('hud-rings').parentElement;
      if (statEl) {
        statEl.classList.remove('pop');
        void statEl.offsetWidth;
        statEl.classList.add('pop');
      }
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
  snapCameraForMode();
  world.update(sim.state, clock, 1 / 60, true);
  updateCamera(1 / 60);
  renderer.render(world.scene, camera);
  lastCalls = renderer.info.render.calls;
  lastTriangles = renderer.info.render.triangles;
}
requestAnimationFrame((t) => {
  lastT = t;
  requestAnimationFrame(frame);
});

// debug hook for automated checks
window.__swoopel = {
  get mode() { return mode; },
  get day() { return day; },
  get sim() { return sim; },
  get mouseFly() { return !!store.mouseFly; },
  get mouseStick() { return mouseStick(); },
  get graphics() { return store.graphics; },
  set graphics(level) { setGraphics(level); },
  setGraphics,
  get stats() {
    return {
      calls: lastCalls,
      triangles: lastTriangles,
      buildMs: Number(lastBuildMs.toFixed(2)),
      frameMs: Number(avgFrameMs.toFixed(2)),
      fps: avgFrameMs > 0 ? Math.round(1000 / avgFrameMs) : 0,
      graphics: store.graphics,
    };
  },
  toggleMouseFly,
  start: startFlight,
  restart: restartFlight,
  menu: goMenu,
};
