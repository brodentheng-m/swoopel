// Swoopel — deterministic daily course + fixed-wing flight model.
// Pure ES module (no dependencies) so it runs in the browser and under Node tests.

export const G = 9.81;
export const EPOCH_UTC = Date.UTC(2026, 0, 1);
export const RING_RADIUS = 18;
export const PLANE = {
  name: 'Skyhawk',
  maxSpeed: 90,        // top speed, level, full throttle (m/s)
  thrust: 4.0,         // max acceleration at 100% throttle (m/s^2)
  stall: 23,           // 1g wings-level stall speed (m/s)
  cruise: 46,          // comfortable starting speed (m/s)
  maxBank: 1.08,       // ~62 deg max bank angle (rad)
  minPitch: -0.44,     // ~-25 deg max nose-down attitude (rad)
  maxPitch: 0.46,      // ~+26 deg max nose-up attitude (rad)
  maxRollRate: 1.12,   // ~64 deg/s max roll rate (rad/s)
  maxPitchRate: 0.62,  // ~35.5 deg/s max pitch rate (rad/s)
  throttleRate: 0.55,  // persistent throttle lever slew rate (fraction/s)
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
const ARCHETYPES = ['arch', 'seastacks', 'canyon', 'bridge'];

export const PLANE_HIT_RADIUS = 2.6;

// ---------- obstacle geometry & collision math ----------
// Obstacles are deterministic 3D primitives consumed by both createSim (collision)
// and world/terrain (visual rock formations):
//   box:      { kind:'box', id, role, group, cx, cy, cz, hx, hy, hz, rotY, capGrass, reason }
//   cylinder: { kind:'cylinder', id, role, group, cx, cz, yMin, yMax, rBottom, rTop, sides, capGrass, reason }

export function distToObstacle(x, y, z, obs) {
  if (obs.kind === 'box') {
    const dx = x - obs.cx;
    const dy = y - obs.cy;
    const dz = z - obs.cz;
    const cosR = Math.cos(obs.rotY);
    const sinR = Math.sin(obs.rotY);
    const lx = dx * cosR - dz * sinR;
    const lz = dx * sinR + dz * cosR;
    const ox = Math.abs(lx) - obs.hx;
    const oy = Math.abs(dy) - obs.hy;
    const oz = Math.abs(lz) - obs.hz;
    if (ox <= 0 && oy <= 0 && oz <= 0) {
      return Math.max(ox, oy, oz);
    }
    return Math.hypot(Math.max(0, ox), Math.max(0, oy), Math.max(0, oz));
  }
  if (obs.kind === 'cylinder') {
    const h = Math.max(1e-4, obs.yMax - obs.yMin);
    const t = clamp((y - obs.yMin) / h, 0, 1);
    const rAtY = obs.rBottom + (obs.rTop - obs.rBottom) * t;
    const horiz = Math.hypot(x - obs.cx, z - obs.cz) - rAtY;
    if (y >= obs.yMin && y <= obs.yMax) {
      if (horiz <= 0) {
        return Math.max(horiz, obs.yMin - y, y - obs.yMax);
      }
      const dr = obs.rBottom - obs.rTop;
      const cosSlope = h / Math.hypot(h, dr);
      return horiz * cosSlope;
    }
    const dy = y < obs.yMin ? obs.yMin - y : y - obs.yMax;
    return Math.hypot(Math.max(0, horiz), dy);
  }
  return Infinity;
}

export function minObstacleClearance(x, y, z, obstacles) {
  if (!obstacles || !obstacles.length) return Infinity;
  let best = Infinity;
  for (let i = 0; i < obstacles.length; i++) {
    const d = distToObstacle(x, y, z, obstacles[i]);
    if (d < best) best = d;
  }
  return best;
}

export function checkObstacleHit(x, y, z, obstacles, hitRadius = PLANE_HIT_RADIUS) {
  if (!obstacles || !obstacles.length) return null;
  for (let i = 0; i < obstacles.length; i++) {
    if (distToObstacle(x, y, z, obstacles[i]) < hitRadius) {
      return obstacles[i];
    }
  }
  return null;
}

export function segmentMinClearance(a, b, obstacles, samples = 24) {
  if (!obstacles || !obstacles.length) return Infinity;
  let best = Infinity;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const z = a.z + (b.z - a.z) * t;
    const d = minObstacleClearance(x, y, z, obstacles);
    if (d < best) best = d;
  }
  return best;
}

function makeBox(id, role, group, cx, cy, cz, hx, hy, hz, rotY, capGrass, reason) {
  return { kind: 'box', id, role, group, cx, cy, cz, hx, hy, hz, rotY, capGrass: !!capGrass, reason };
}

function makeCylinder(id, role, group, cx, cz, yMin, yMax, rBottom, rTop, sides, capGrass, reason) {
  return { kind: 'cylinder', id, role, group, cx, cz, yMin, yMax, rBottom, rTop, sides, capGrass: !!capGrass, reason };
}

// ---------- daily course ----------

export function genDay(dateKey) {
  const dayNum = dayNumberFromKey(dateKey);
  const seed = hashStr(`hangarle|flight|v1|${dateKey}`);
  const rng = mulberry32(seed);

  // Preserve the first 3 draws so existing day names, palettes, and wind stay consistent
  // (e.g. 2026-12-18 #352 stays "Copper Coast" with the golden-hour palette).
  const name = `${PLACE_A[Math.floor(rng() * PLACE_A.length)]} ${PLACE_B[Math.floor(rng() * PLACE_B.length)]}`;
  const paletteIdx = Math.floor(rng() * PALETTES.length);
  const wind = { x: (rng() * 2 - 1) * 2.5 };

  // Secondary deterministic stream for rich course layout, shortcuts, and terrain obstacles.
  const crng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const start = { x: 0, y: 120, z: 60, heading: 0, pitch: -0.05, speed: PLANE.cruise };

  const archetype = ARCHETYPES[Math.floor(crng() * ARCHETYPES.length)];
  const shortcutLeg = Math.floor(crng() * 5); // 0..4 (between ring shortcutLeg and shortcutLeg+1)

  const ringCount = 6;
  const rings = [];
  let x = (crng() * 2 - 1) * 72;
  let y = 76 + crng() * 38;
  let z = -355 - crng() * 35;
  rings.push({ x, y, z, r: RING_RADIUS });

  for (let i = 1; i < ringCount; i++) {
    const isShortcutLeg = i === shortcutLeg + 1;
    const isApproachLeg = i === shortcutLeg;
    const isExitLeg = i === shortcutLeg + 2;
    if (isShortcutLeg) {
      const dz = 500 + crng() * 45;
      const driftX = (crng() * 2 - 1) * 52;
      x = clamp(x + driftX, -140, 140);
      const midX = (rings[i - 1].x + x) * 0.5;
      if (Math.abs(midX) > 110) {
        x -= Math.sign(midX) * (Math.abs(midX) - 110) * 1.5;
        x = clamp(x, -140, 140);
      }
      const dy = (crng() * 2 - 1) * 18;
      y = clamp(y + dy, 68, 122);
      z -= dz;
    } else if (isApproachLeg || isExitLeg) {
      const dz = 285 + crng() * 50;
      const driftX = (crng() * 2 - 1) * 68;
      x = clamp(x + driftX, -145, 145);
      const yTarget = 72 + crng() * 48;
      y = clamp(y + (yTarget - y) * 0.72, 66, 126);
      z -= dz;
    } else {
      const dz = 275 + crng() * 55;
      const driftX = (crng() * 2 - 1) * 100;
      x = clamp(x + driftX, -175, 175);
      const yTarget = 58 + crng() * 90;
      y = clamp(y + (yTarget - y) * 0.75, 56, 150);
      z -= dz;
    }
    rings.push({ x, y, z, r: RING_RADIUS });
  }

  const obstacles = [];
  const safeWaypoints = [null, null, null, null, null];

  // ---- Build featured deliberate shortcut on shortcutLeg (Ring A -> Ring B) ----
  const rA = rings[shortcutLeg];
  const rB = rings[shortcutLeg + 1];
  const vx = rB.x - rA.x;
  const vy = rB.y - rA.y;
  const vz = rB.z - rA.z;
  const legLen = Math.hypot(vx, vz);
  const fx = vx / legLen;
  const fz = vz / legLen;
  const rx = -fz;
  const rz = fx;
  const yaw = Math.atan2(fx, -fz);
  const rotY = -yaw;

  const tMid = 0.48 + crng() * 0.04;
  const scCenter = {
    x: rA.x + vx * tMid,
    y: rA.y + vy * tMid,
    z: rA.z + vz * tMid,
  };

  // Local frame centered at scCenter with rotation rotY:
  // +lx = right perpendicular to A->B, -lz = forward toward B, +lz = back toward A
  const scWorld = (lx, ly, lz) => ({
    x: scCenter.x + lx * rx - lz * fx,
    y: ly,
    z: scCenter.z + lx * rz - lz * fz,
  });

  const safeSide = scCenter.x > 16 ? -1 : scCenter.x < -16 ? 1 : (crng() < 0.5 ? -1 : 1);
  const blockedSide = -safeSide;

  const gapWidth = 38 + crng() * 6;        // 38..44m rock-to-rock clear opening width
  const gapHalfW = gapWidth * 0.5;
  const gapHeight = (archetype === 'arch' || archetype === 'bridge')
    ? 30 + crng() * 6                      // 30..36m clear roofed height
    : 84;                                  // open-sky vertical slot height
  const gapHalfH = (archetype === 'arch' || archetype === 'bridge') ? gapHeight * 0.5 : 18;
  const wallHalfD = 15 + crng() * 5;       // 30..40m rock depth along leg
  const safeWallLen = 122 + crng() * 14;   // 122..136m lateral span on safe side
  const blockedWallLen = 225 + crng() * 35;
  const ridgeTop = Math.max(156, scCenter.y + 68 + crng() * 18);

  const safeWallDepth = archetype === 'canyon' ? wallHalfD + 11 : wallHalfD;
  const safeDetourOffset = gapHalfW + safeWallLen + 42 + safeWallDepth * 0.55;
  const safeWaypoint = scWorld(safeSide * safeDetourOffset, scCenter.y, 0);
  safeWaypoints[shortcutLeg] = safeWaypoint;

  const entryOffset = 65;
  const entry = scWorld(0, scCenter.y - vy * (entryOffset / legLen), entryOffset);
  const exit = scWorld(0, scCenter.y + vy * (entryOffset / legLen), -entryOffset);

  const directDist = Math.hypot(rB.x - rA.x, rB.y - rA.y, rB.z - rA.z);
  const safeDist =
    Math.hypot(safeWaypoint.x - rA.x, safeWaypoint.y - rA.y, safeWaypoint.z - rA.z) +
    Math.hypot(rB.x - safeWaypoint.x, rB.y - safeWaypoint.y, rB.z - safeWaypoint.z);
  const savedDist = safeDist - directDist;

  // Helper to place a local-frame OBB in world coords
  const addLocalBox = (id, role, lx0, lx1, y0, y1, hz, capGrass, reason) => {
    const midLx = (lx0 + lx1) * 0.5;
    const hx = Math.abs(lx1 - lx0) * 0.5;
    const cy = (y0 + y1) * 0.5;
    const hy = (y1 - y0) * 0.5;
    const w = scWorld(midLx, cy, 0);
    obstacles.push(makeBox(id, role, 'shortcut', w.x, w.y, w.z, hx, hy, hz, rotY, capGrass, reason));
  };

  if (archetype === 'arch') {
    addLocalBox(
      'sc-arch-safe-wall', 'shortcut-wall',
      safeSide * gapHalfW, safeSide * (gapHalfW + safeWallLen),
      -18, ridgeTop, wallHalfD, true, 'CLIPPED THE ARCH'
    );
    addLocalBox(
      'sc-arch-headland', 'shortcut-wall',
      blockedSide * gapHalfW, blockedSide * (gapHalfW + blockedWallLen),
      -18, ridgeTop + 14, wallHalfD + 4, true, 'HIT THE RIDGE'
    );
    addLocalBox(
      'sc-arch-lintel', 'shortcut-lintel',
      -(gapHalfW + 10), gapHalfW + 10,
      scCenter.y + gapHalfH, ridgeTop - 5, wallHalfD - 1, true, 'STRUCK THE ARCH'
    );
    const sillTop = Math.max(10, scCenter.y - gapHalfH);
    addLocalBox(
      'sc-arch-sill', 'shortcut-sill',
      -(gapHalfW + 8), gapHalfW + 8,
      -18, sillTop, wallHalfD - 2, false, 'HIT THE ROCKS'
    );
  } else if (archetype === 'bridge') {
    const pierRBot = 18;
    const pierRTop = 14.5;
    const pSafe = scWorld(safeSide * (gapHalfW + pierRBot + 1), 0, 0);
    const pBlk = scWorld(blockedSide * (gapHalfW + pierRBot + 1), 0, 0);
    obstacles.push(makeCylinder(
      'sc-bridge-pier-safe', 'shortcut-pier', 'shortcut',
      pSafe.x, pSafe.z, -18, scCenter.y + gapHalfH + 6, pierRBot, pierRTop, 8, false, 'HIT THE BRIDGE PIER'
    ));
    obstacles.push(makeCylinder(
      'sc-bridge-pier-blk', 'shortcut-pier', 'shortcut',
      pBlk.x, pBlk.z, -18, scCenter.y + gapHalfH + 6, pierRBot, pierRTop, 8, false, 'HIT THE BRIDGE PIER'
    ));
    addLocalBox(
      'sc-bridge-safe-span', 'shortcut-wall',
      safeSide * (gapHalfW + 16), safeSide * (gapHalfW + safeWallLen),
      -18, ridgeTop - 8, wallHalfD - 2, true, 'CLIPPED THE BRIDGE'
    );
    addLocalBox(
      'sc-bridge-blk-span', 'shortcut-wall',
      blockedSide * (gapHalfW + 16), blockedSide * (gapHalfW + blockedWallLen),
      -18, ridgeTop + 12, wallHalfD + 2, true, 'HIT THE CLIFF'
    );
    addLocalBox(
      'sc-bridge-deck', 'shortcut-lintel',
      -(gapHalfW + 24), gapHalfW + 24,
      scCenter.y + gapHalfH, ridgeTop - 10, wallHalfD - 3, true, 'STRUCK THE BRIDGE'
    );
  } else if (archetype === 'seastacks') {
    const innerRBot = 21;
    const innerRTop = 13.5;
    const pSafe = scWorld(safeSide * (gapHalfW + innerRBot + 1), 0, 0);
    const pBlk = scWorld(blockedSide * (gapHalfW + innerRBot + 1), 0, 0);
    obstacles.push(makeCylinder(
      'sc-stack-inner-safe', 'shortcut-stack', 'shortcut',
      pSafe.x, pSafe.z, -18, ridgeTop + 8, innerRBot, innerRTop, 8, true, 'HIT THE SEA STACK'
    ));
    obstacles.push(makeCylinder(
      'sc-stack-inner-blk', 'shortcut-stack', 'shortcut',
      pBlk.x, pBlk.z, -18, ridgeTop + 14, innerRBot, innerRTop + 1, 8, true, 'HIT THE SEA STACK'
    ));
    // Chain of overlapping sea stacks spanning the safe-side barrier cleanly
    const chainCount = 3;
    const chainStart = gapHalfW + 48;
    const chainEnd = gapHalfW + safeWallLen - 22;
    for (let k = 0; k < chainCount; k++) {
      const frac = chainCount > 1 ? k / (chainCount - 1) : 0.5;
      const lx = safeSide * (chainStart + (chainEnd - chainStart) * frac);
      const lz = (k % 2 === 0 ? 1 : -1) * (4 + crng() * 5);
      const w = scWorld(lx, 0, lz);
      const rBot = 25 + crng() * 4;
      const rTop = 15 + crng() * 4;
      const yTop = ridgeTop - 10 + (k === 1 ? 14 : 0) + crng() * 10;
      obstacles.push(makeCylinder(
        `sc-stack-chain-${k}`, 'shortcut-stack', 'shortcut',
        w.x, w.z, -18, yTop, rBot, rTop, 8, true, 'HIT THE SEA STACK'
      ));
    }
    addLocalBox(
      'sc-stack-headland', 'shortcut-wall',
      blockedSide * (gapHalfW + 30), blockedSide * (gapHalfW + blockedWallLen),
      -18, ridgeTop + 10, wallHalfD + 5, true, 'HIT THE CLIFF'
    );
    const reefTop = Math.max(8, scCenter.y - 24);
    addLocalBox(
      'sc-stack-reef', 'shortcut-sill',
      -(gapHalfW + 8), gapHalfW + 8,
      -18, reefTop, wallHalfD - 5, false, 'HIT THE REEF'
    );
  } else {
    // 'canyon': twin flat-topped coastal mesas forming a dramatic slot canyon
    addLocalBox(
      'sc-canyon-safe-mesa', 'shortcut-mesa',
      safeSide * gapHalfW, safeSide * (gapHalfW + safeWallLen),
      -18, ridgeTop, wallHalfD + 11, true, 'CLIPPED THE CANYON WALL'
    );
    addLocalBox(
      'sc-canyon-blk-mesa', 'shortcut-mesa',
      blockedSide * gapHalfW, blockedSide * (gapHalfW + blockedWallLen),
      -18, ridgeTop + 16, wallHalfD + 13, true, 'CLIPPED THE CANYON WALL'
    );
    const floorTop = Math.max(10, scCenter.y - 23);
    addLocalBox(
      'sc-canyon-floor', 'shortcut-sill',
      -(gapHalfW + 6), gapHalfW + 6,
      -18, floorTop, wallHalfD + 5, false, 'HIT THE CANYON FLOOR'
    );
  }

  const shortcut = {
    id: `shortcut-${archetype}`,
    archetype,
    legIdx: shortcutLeg,
    entry,
    center: scCenter,
    exit,
    yaw,
    rotY,
    gapWidth,
    gapHeight,
    wallDepth: wallHalfD * 2,
    safeSide,
    safeWaypoint,
    directDist,
    safeDist,
    savedDist,
  };

  // ---- Secondary terrain obstacles on other legs (terrain to fly around) ----
  const otherLegs = [0, 1, 2, 3, 4].filter((l) => l !== shortcutLeg);
  // Deterministic Fisher-Yates shuffle on otherLegs
  for (let i = otherLegs.length - 1; i > 0; i--) {
    const j = Math.floor(crng() * (i + 1));
    const tmp = otherLegs[i]; otherLegs[i] = otherLegs[j]; otherLegs[j] = tmp;
  }
  const secLegCount = 2 + Math.floor(crng() * 2); // 2 or 3 legs get secondary terrain obstacles

  function passesGlobalClearance(prims, candidateSafeWp) {
    for (const p of prims) {
      if (distToObstacle(start.x, start.y, start.z, p) < 72) return false;
      for (let i = 0; i < rings.length; i++) {
        const r = rings[i];
        if (distToObstacle(r.x, r.y, r.z, p) < 42) return false;
      }
      if (distToObstacle(safeWaypoint.x, safeWaypoint.y, safeWaypoint.z, p) < 46) return false;
      if (segmentMinClearance(entry, exit, [p], 12) < 42) return false;
      if (candidateSafeWp && distToObstacle(candidateSafeWp.x, candidateSafeWp.y, candidateSafeWp.z, p) < 34) {
        return false;
      }
    }
    return true;
  }

  for (let k = 0; k < secLegCount && k < otherLegs.length; k++) {
    const lIdx = otherLegs[k];
    const a = rings[lIdx];
    const b = rings[lIdx + 1];
    const lvx = b.x - a.x, lvy = b.y - a.y, lvz = b.z - a.z;
    const len = Math.hypot(lvx, lvz);
    if (len < 240) continue;
    const lfx = lvx / len, lfz = lvz / len;
    const lrx = -lfz, lrz = lfx;
    const lYaw = Math.atan2(lfx, -lfz);
    const lRotY = -lYaw;
    const tm = 0.45 + crng() * 0.10;
    const mx = a.x + lvx * tm;
    const my = a.y + lvy * tm;
    const mz = a.z + lvz * tm;
    const toW = (lx, ly, lz) => ({
      x: mx + lx * lrx - lz * lfx,
      y: ly,
      z: mz + lx * lrz - lz * lfz,
    });

    const style = Math.floor(crng() * 3); // 0 spire, 1 headland spur, 2 twin crags
    // On the leg immediately after the shortcut, place obstacles on safeSide so the natural
    // exit momentum from the safe sweep never gets blindsided by a rock wall.
    const side = (lIdx === shortcutLeg + 1) ? safeSide : (mx >= 0 ? 1 : -1);
    const candPrims = [];
    let candWp = null;

    if (style === 0) {
      // Sea spire flanking the leg centerline: bank gracefully around the open side
      const rBot = 19 + crng() * 5;
      const rTop = 11 + crng() * 4;
      const yTop = Math.max(150, my + 58 + crng() * 25);
      const p = toW(side * (38 + crng() * 10), 0, 0);
      candPrims.push(makeCylinder(
        `obs-spire-${lIdx}`, 'spire', `leg-${lIdx}`,
        p.x, p.z, -18, yTop, rBot, rTop, 8, true, 'HIT THE SEA STACK'
      ));
      // Companion rock stack further out on the same side
      const p2 = toW(side * (70 + crng() * 14), 0, (crng() - 0.5) * 28);
      candPrims.push(makeCylinder(
        `obs-spire-${lIdx}-b`, 'spire', `leg-${lIdx}`,
        p2.x, p2.z, -18, yTop * 0.72, 16, 10, 7, true, 'HIT THE ROCKS'
      ));
      candWp = toW(-side * 34, my, 0);
    } else if (style === 1) {
      // Headland cliff spur jutting from the bay flank
      const hx = 44 + crng() * 14;
      const hz = 15 + crng() * 5;
      const yTop = Math.max(160, my + 62 + crng() * 24);
      const innerEdge = 36 + crng() * 10;
      const p = toW(side * (innerEdge + hx), (yTop - 18) * 0.5, 0);
      candPrims.push(makeBox(
        `obs-spur-${lIdx}`, 'spur', `leg-${lIdx}`,
        p.x, p.y, p.z, hx, (yTop + 18) * 0.5, hz, lRotY, true, 'CLIPPED THE RIDGE'
      ));
      candWp = toW(-side * 30, my, 0);
    } else {
      // Twin coastal crags framing a wide scenic channel straight through the leg
      const halfSpan = 58 + crng() * 8;
      const rBot = 20 + crng() * 4;
      const rTop = 12 + crng() * 3;
      const yTopL = Math.max(148, my + 55 + crng() * 28);
      const yTopR = Math.max(148, my + 55 + crng() * 28);
      const pL = toW(-halfSpan, 0, -6);
      const pR = toW(halfSpan, 0, 6);
      candPrims.push(makeCylinder(
        `obs-crag-${lIdx}-l`, 'crag', `leg-${lIdx}`,
        pL.x, pL.z, -18, yTopL, rBot, rTop, 8, true, 'HIT THE ROCKS'
      ));
      candPrims.push(makeCylinder(
        `obs-crag-${lIdx}-r`, 'crag', `leg-${lIdx}`,
        pR.x, pR.z, -18, yTopR, rBot, rTop, 8, true, 'HIT THE ROCKS'
      ));
      candWp = null; // straight through the ~62m channel is safe and clear
    }

    if (passesGlobalClearance(candPrims, candWp)) {
      for (const p of candPrims) obstacles.push(p);
      if (candWp) safeWaypoints[lIdx] = candWp;
    }
  }

  return {
    dateKey,
    dayNum,
    seed,
    name,
    paletteIdx,
    wind,
    rings,
    start,
    archetype,
    obstacles,
    shortcut,
    shortcuts: [shortcut],
    safeWaypoints,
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
    pitchRate: 0,
    bank: 0,
    bankTarget: 0,
    rollRate: 0,
    gamma: day.start.pitch,
    alpha: 0,
    speed: day.start.speed,
    vy: day.start.speed * Math.sin(day.start.pitch),
    throttle: 0.5,
    throttleTarget: 0.5,
    throttleLevel: 0.5,
    loadFactor: 1,
    stallSpeed: PLANE.stall,
    crashed: false,
    crashReason: '',
    finished: false,
    ringIdx: 0,
    elapsed: 0,
    events: [],
    stalled: false,
  };
}

// ---------- fixed-wing flight model ----------
// 3-DOF wind-axes aerodynamics (thrust, lift, parasite + induced drag, gravity)
// paired with rate-damped pitch/bank attitude controls (no auto-centering)
// and a persistent throttle lever with realistic engine spool lag.

const CL_MAX = 1.45;
const CL_ALPHA = 4.8;
const ALPHA_0 = 0.065; // ~3.7 deg camber + wing incidence
const ALPHA_STALL = CL_MAX / CL_ALPHA - ALPHA_0; // ~13.6 deg
const Q_OVER_W = G / (PLANE.stall * PLANE.stall * CL_MAX); // 0.5 * rho * S / m
const CD0 = 0.0372;
const K_IND = 0.20;
const K_MANEUVER = 0.010;

export function createSim(day, state) {
  const s = state || startState(day);
  if (typeof s.throttleLevel !== 'number') s.throttleLevel = s.throttle;
  if (typeof s.rollRate !== 'number') s.rollRate = 0;
  if (typeof s.pitchRate !== 'number') s.pitchRate = 0;
  if (typeof s.gamma !== 'number') s.gamma = s.pitch;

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

    // Persistent throttle lever (Q/E or wheel): stays exactly where set when input is 0.
    if (thrIn !== 0) {
      s.throttleTarget = clamp(s.throttleTarget + thrIn * PLANE.throttleRate * dt, 0, 1);
    } else {
      s.throttleTarget = clamp(s.throttleTarget, 0, 1);
    }
    s.throttle = s.throttleTarget;
    // Engine spool lags the lever slightly (~0.4s time constant) for prop feel.
    s.throttleLevel += (s.throttleTarget - s.throttleLevel) * Math.min(1, dt * 2.5);

    // Derive current flight-path angle from velocity (stays consistent if vy is edited externally).
    let gamma = Math.asin(clamp(s.vy / Math.max(s.speed, 1), -0.94, 0.94));

    // Stall speed rises with load factor in a bank: v_stall(phi) = v_stall0 / sqrt(cos phi).
    const cosBankPrev = Math.max(0.35, Math.cos(s.bank));
    const vStallPrev = PLANE.stall / Math.sqrt(cosBankPrev);
    const alphaPrev = s.pitch - gamma;
    const prevAlphaOver = Math.max(0, alphaPrev - ALPHA_STALL);
    const prevSpeedDeficit = Math.max(0, 1 - s.speed / vStallPrev);
    const wasStalled = s.speed < vStallPrev || alphaPrev > ALPHA_STALL;

    // Aerodynamic control effectiveness scales gently with airspeed and softens in stall.
    const speedAuth = clamp((s.speed - 8) / 22, 0.42, 1.0);
    const ctrlAuth = speedAuth * (wasStalled ? 0.55 : 1.0);

    // Roll: rate-command with damping, NO auto-level when rollIn === 0.
    const targetRollRate = rollIn * PLANE.maxRollRate * ctrlAuth;
    s.rollRate += (targetRollRate - s.rollRate) * Math.min(1, dt * 11.0);
    if (rollIn === 0 && Math.abs(s.rollRate) < 1e-4) s.rollRate = 0;
    const nextBank = s.bank + s.rollRate * dt;
    if (nextBank > PLANE.maxBank) {
      s.bank = PLANE.maxBank;
      s.rollRate = Math.min(0, s.rollRate);
    } else if (nextBank < -PLANE.maxBank) {
      s.bank = -PLANE.maxBank;
      s.rollRate = Math.max(0, s.rollRate);
    } else {
      s.bank = nextBank;
    }
    s.bankTarget = s.bank;

    // Pitch: rate-command with damping, NO auto-center when pitchIn === 0.
    // During a stall, aerodynamic nose-drop gently pitches down to recover speed.
    const stallDepth = wasStalled ? clamp(prevSpeedDeficit * 2.5 + prevAlphaOver * 3.5, 0.15, 1.0) : 0;
    const stallNoseDrop = wasStalled ? -0.45 * stallDepth : 0;
    const targetPitchRate = pitchIn * PLANE.maxPitchRate * ctrlAuth + stallNoseDrop;
    s.pitchRate += (targetPitchRate - s.pitchRate) * Math.min(1, dt * 10.0);
    if (pitchIn === 0 && !wasStalled && Math.abs(s.pitchRate) < 1e-4) s.pitchRate = 0;
    const nextPitch = s.pitch + s.pitchRate * dt;
    if (nextPitch > PLANE.maxPitch) {
      s.pitch = PLANE.maxPitch;
      s.pitchRate = Math.min(0, s.pitchRate);
    } else if (nextPitch < PLANE.minPitch) {
      s.pitch = PLANE.minPitch;
      s.pitchRate = Math.max(0, s.pitchRate);
    } else {
      s.pitch = nextPitch;
    }
    s.pitchTarget = s.pitch;

    // Aerodynamic forces at updated attitude
    const cosBank = Math.max(0.35, Math.cos(s.bank));
    const vStall = PLANE.stall / Math.sqrt(cosBank);
    const alpha = s.pitch - gamma;
    const alphaOver = Math.max(0, alpha - ALPHA_STALL);
    const speedDeficit = Math.max(0, 1 - s.speed / vStall);
    s.stallSpeed = vStall;
    s.alpha = alpha;
    s.stalled = s.speed < vStall || alpha > ALPHA_STALL;

    let cl;
    if (alpha <= ALPHA_STALL) {
      cl = clamp(CL_ALPHA * (alpha + ALPHA_0), -0.75, CL_MAX);
    } else {
      cl = CL_MAX * Math.max(0.28, 1 - 2.6 * alphaOver);
    }
    if (s.speed < vStall) {
      cl *= 0.45 + 0.55 * clamp(s.speed / vStall, 0, 1);
    }

    const q = Q_OVER_W * s.speed * s.speed;
    const lift = q * cl;
    const loadFactor = Math.abs(lift) / G;
    const bankLoad = (1 / cosBank) * clamp(s.speed / vStall, 0, 1);
    const nEff = Math.max(loadFactor, bankLoad);
    s.loadFactor = loadFactor;

    const cdStall = s.stalled ? (0.07 + 0.35 * alphaOver + 0.18 * speedDeficit) : 0;
    const cd = CD0 + K_IND * cl * cl + K_MANEUVER * Math.max(0, nEff - 1) + cdStall;
    const drag = q * cd;
    const thrust = PLANE.thrust * s.throttleLevel;

    // Energy & flight-path equations (wind axes)
    const vEff = Math.max(s.speed, 10);
    const accel = thrust * Math.cos(alpha) - drag - G * Math.sin(gamma);
    s.speed = Math.max(5, s.speed + accel * dt);

    const normalAccel = (lift + thrust * Math.sin(alpha)) * Math.cos(s.bank) - G * Math.cos(gamma);
    gamma = clamp(gamma + (normalAccel / vEff) * dt, -0.78, 0.72);

    // Coordinated turn: horizontal component of lift bends the flight path.
    // In steady level turns L*sin(phi) = g*tan(phi), so omega = g*tan(phi)/v (faster = wider turns).
    const cosGamma = Math.max(0.4, Math.cos(gamma));
    const turnRate = clamp(((lift + thrust * Math.sin(alpha)) * Math.sin(s.bank)) / (Math.max(s.speed, 14) * cosGamma), -0.68, 0.68);
    s.heading += turnRate * dt;

    s.gamma = gamma;
    s.vy = s.speed * Math.sin(gamma);

    const fwd = s.speed * Math.cos(gamma);
    s.x += Math.sin(s.heading) * fwd * dt + day.wind.x * dt;
    s.z += -Math.cos(s.heading) * fwd * dt;
    s.y += s.vy * dt;

    if (s.y < 2.5) {
      s.crashed = true;
      s.crashReason = 'TOUCHED THE GROUND';
      s.events.push({ type: 'crash' });
      return;
    }
    if (day.obstacles && day.obstacles.length) {
      const hit = checkObstacleHit(s.x, s.y, s.z, day.obstacles, PLANE_HIT_RADIUS);
      if (hit) {
        s.crashed = true;
        s.crashReason = hit.reason || 'HIT THE ROCKS';
        s.events.push({ type: 'crash', obstacleId: hit.id });
        return;
      }
    }
    if (s.y > 2600) {
      s.y = 2600;
      s.vy = Math.min(0, s.vy);
      s.gamma = Math.min(0, s.gamma);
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
  const head = `SWOOPEL #${result.dayNum} ✈️`;
  if (result.crashed) {
    return `${head}\n💥 ${result.crashReason}\n${result.name}\nPlay the daily flight: swoopel.com`;
  }
  return `${head} — ${formatTime(result.time)} · ${result.rings}/${result.total} rings\n📍 ${result.name}\nPlay the daily flight: swoopel.com`;
}
