// Hangarle — deterministic daily course + simple arcade flight model.
// Pure ES module (no dependencies) so it runs in the browser and under Node tests.

export const G = 9.81;
export const EPOCH_UTC = Date.UTC(2026, 0, 1);
export const RING_RADIUS = 18;
export const PLANE = {
  name: 'Skyhawk',
  maxSpeed: 90,  // top speed, level, full throttle (m/s)
  thrust: 4.0,   // max acceleration (m/s^2)
  stall: 23,     // stall speed (m/s)
  cruise: 46,    // comfortable starting speed (m/s)
};

export const PALETTES = [
  { id: 'day',    skyTop: 0x5b9bd5, horizon: 0xd6e8f2, fog: 0xcfe4ee, sun: 0xfff4d6, sunI: 2.5, hemiSky: 0xdff1ff, hemiGround: 0x5c7a4a, hemiI: 1.15, cloud: 0xffffff, ground: 0x7ea65a, hill: 0x5b8447, sunPos: [0.45, 0.85, 0.3] },
  { id: 'golden', skyTop: 0x5b82bb, horizon: 0xf6cf9a, fog: 0xf2c98f, sun: 0xffd9a0, sunI: 2.6, hemiSky: 0xffe6c4, hemiGround: 0x5d6a44, hemiI: 1.05, cloud: 0xfff1dd, ground: 0x86a355, hill: 0x667c44, sunPos: [0.75, 0.4, -0.45] },
  { id: 'dusk',   skyTop: 0x30406e, horizon: 0xdd8a70, fog: 0xd28a72, sun: 0xffb27a, sunI: 2.0, hemiSky: 0xd9b7c4, hemiGround: 0x3d4a52, hemiI: 0.95, cloud: 0xf3cfc0, ground: 0x6c7f58, hill: 0x4c5a4a, sunPos: [-0.7, 0.22, 0.45] },
  { id: 'dawn',   skyTop: 0x86a3cf, horizon: 0xf7ddcb, fog: 0xf0d7c8, sun: 0xffe2c0, sunI: 2.2, hemiSky: 0xf2e4ea, hemiGround: 0x4f6350, hemiI: 1.0, cloud: 0xfdeee6, ground: 0x7c9e5e, hill: 0x5a7a50, sunPos: [0.6, 0.28, 0.55] },
  { id: 'night',  skyTop: 0x101a33, horizon: 0x2c3c60, fog: 0x263450, sun: 0xbfd6ff, sunI: 0.9, hemiSky: 0x8fa4d6, hemiGround: 0x1d2836, hemiI: 0.85, cloud: 0x3d4d70, ground: 0x3f5a44, hill: 0x2c4034, sunPos: [-0.35, 0.65, 0.5] },
];

export function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function dateKeyLocal(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function dayNumberFromKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.floor((Date.UTC(y, m - 1, d) - EPOCH_UTC) / 86400000) + 1;
}

export function keyFromDayNumber(n) {
  const d = new Date(EPOCH_UTC + (n - 1) * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

const PLACE_A = ['Pine', 'Willow', 'Cedar', 'Maple', 'Harbor', 'Sunset', 'Silver', 'Copper', 'Granite', 'Meadow', 'Summit', 'Lakeside', 'Redwood', 'Aurora', 'Bayside', 'Foxglove', 'Juniper', 'Clearwater'];
const PLACE_B = ['Skyway', 'Valley', 'Ridge', 'Springs', 'Fjord', 'Basin', 'Coast', 'Pass', 'Shoals', 'Heights'];

// ---------- daily course ----------

export function genDay(dateKey) {
  const dayNum = dayNumberFromKey(dateKey);
  const seed = hashStr(`hangarle|flight|v1|${dateKey}`);
  const rng = mulberry32(seed);

  const name = `${PLACE_A[Math.floor(rng() * PLACE_A.length)]} ${PLACE_B[Math.floor(rng() * PLACE_B.length)]}`;
  const paletteIdx = Math.floor(rng() * PALETTES.length);
  const wind = { x: (rng() * 2 - 1) * 2.5 };

  const ringCount = 6;
  const rings = [];
  let x = 0;
  let y = 105;
  let z = -330;
  for (let i = 0; i < ringCount; i++) {
    const driftX = (rng() * 2 - 1) * 70;
    x = Math.max(-150, Math.min(150, x + driftX));
    const yTarget = 55 + rng() * 95;
    y = Math.max(40, Math.min(165, y + (yTarget - y) * 0.75));
    rings.push({ x, y, z, r: RING_RADIUS });
    z -= 265 + rng() * 90;
  }

  return {
    dateKey,
    dayNum,
    seed,
    name,
    paletteIdx,
    wind,
    rings,
    start: { x: 0, y: 120, z: 60, heading: 0, pitch: -0.05, speed: PLANE.cruise },
  };
}

export function startState(day) {
  return {
    x: day.start.x,
    y: day.start.y,
    z: day.start.z,
    heading: day.start.heading,
    pitch: day.start.pitch,
    pitchTarget: day.start.pitch,
    bank: 0,
    bankTarget: 0,
    speed: day.start.speed,
    vy: day.start.speed * Math.sin(day.start.pitch),
    throttle: 0.5,
    throttleTarget: 0.5,
    crashed: false,
    crashReason: '',
    finished: false,
    ringIdx: 0,
    elapsed: 0,
    events: [],
    stalled: false,
  };
}

// ---------- flight model ----------

export function createSim(day, state) {
  const s = state || startState(day);
  const dragK = PLANE.thrust / (PLANE.maxSpeed * PLANE.maxSpeed);

  function step(dt, input) {
    if (s.crashed || s.finished) return s;
    let remaining = Math.min(Math.max(dt, 0), 0.1);
    while (remaining > 0) {
      const h = Math.min(remaining, 1 / 90);
      sub(h, input || {});
      remaining -= h;
      if (s.crashed || s.finished) break;
    }
    return s;
  }

  function sub(dt, inp) {
    const pitchIn = clamp(inp.pitch || 0, -1, 1);
    const rollIn = clamp(inp.roll || 0, -1, 1);
    const thrIn = clamp(inp.throttle || 0, -1, 1);

    s.elapsed += dt;
    s.throttleTarget = clamp(s.throttleTarget + thrIn * 0.8 * dt, 0, 1);
    s.throttle += clamp(s.throttleTarget - s.throttle, -1.3 * dt, 1.3 * dt);

    // pitch: holding up/down moves the nose at a steady rate (trimmed attitude holds)
    if (pitchIn !== 0) s.pitchTarget = clamp(s.pitchTarget + pitchIn * 0.45 * dt, -0.42, 0.52);
    s.pitch += clamp(s.pitchTarget - s.pitch, -0.9 * dt, 0.9 * dt);

    // bank: A/D rolls, letting go levels the wings (arcade friendly)
    if (rollIn !== 0) s.bankTarget = clamp(s.bankTarget + rollIn * 2.0 * dt, -0.9, 0.9);
    else s.bankTarget += clamp(-s.bankTarget, -1.5 * dt, 1.5 * dt);
    s.bank += clamp(s.bankTarget - s.bank, -1.9 * dt, 1.9 * dt);

    // speed
    const accel = PLANE.thrust * s.throttle - dragK * s.speed * s.speed - G * Math.sin(s.pitch);
    s.speed = Math.max(0, s.speed + accel * dt);

    // stall: too slow and the nose drops / you mush
    const lift = clamp(s.speed / PLANE.stall, 0, 1);
    s.stalled = s.speed < PLANE.stall;
    if (s.stalled) s.pitchTarget -= 1.4 * (1 - lift) * dt;

    // turn from bank
    const turnRate = clamp((G * Math.tan(s.bank)) / Math.max(s.speed, 20), -0.45, 0.45);
    s.heading += turnRate * dt;

    // vertical speed with a little lag so flare/level feel natural
    const vyTarget = s.speed * Math.sin(s.pitch) - 0.45 - (1 - lift) * 18;
    s.vy += (vyTarget - s.vy) * Math.min(1, dt * 1.6);

    const fwd = s.speed * Math.cos(s.pitch);
    s.x += Math.sin(s.heading) * fwd * dt + day.wind.x * dt;
    s.z += -Math.cos(s.heading) * fwd * dt;
    s.y += s.vy * dt;

    if (s.y < 2.5) {
      s.crashed = true;
      s.crashReason = 'TOUCHED THE GROUND';
      s.events.push({ type: 'crash' });
      return;
    }
    if (s.y > 2600) {
      s.y = 2600;
      s.vy = Math.min(0, s.vy);
    }

    // rings
    const ring = day.rings[s.ringIdx];
    if (ring) {
      const dx = s.x - ring.x, dy = s.y - ring.y, dz = s.z - ring.z;
      if (dx * dx + dy * dy + dz * dz < ring.r * ring.r) {
        s.events.push({ type: 'ring', idx: s.ringIdx });
        s.ringIdx += 1;
        if (s.ringIdx >= day.rings.length) {
          s.finished = true;
          s.events.push({ type: 'finished' });
        }
      }
    }
  }

  return { state: s, step, day };
}

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function formatTime(t) {
  const m = Math.floor(t / 60);
  const sec = t - m * 60;
  return m > 0 ? `${m}:${sec.toFixed(1).padStart(4, '0')}` : `${sec.toFixed(1)}s`;
}

export function shareText(result) {
  const head = `HANGARLE #${result.dayNum} ✈️`;
  if (result.crashed) {
    return `${head}\n💥 ${result.crashReason}\n${result.name}\nPlay the daily flight: hangarle.com`;
  }
  return `${head} — ${formatTime(result.time)} · ${result.rings}/${result.total} rings\n📍 ${result.name}\nPlay the daily flight: hangarle.com`;
}
