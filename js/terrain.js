// Deterministic faceted low-poly coastal archipelago terrain, stylized coastal water,
// course rock obstacles / shortcut formations, and the starting coastal airfield peninsula.
import * as THREE from '../vendor/three.module.min.js';
import { mulberry32, minObstacleClearance } from './physics.js';
import { mergeColoredParts, mergeSimpleGeos, freezeStatic, getQualityPreset } from './geo.js';

// Fast deterministic 2D value noise (seeded)
function makeNoise2D(seed) {
  const rng = mulberry32(seed);
  const perm = new Uint8Array(512);
  const base = new Uint8Array(256);
  for (let i = 0; i < 256; i++) base[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = base[i]; base[i] = base[j]; base[j] = tmp;
  }
  for (let i = 0; i < 512; i++) perm[i] = base[i & 255];

  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const hash = (ix, iz) => perm[(perm[ix & 255] + (iz & 255)) & 255] / 255;

  function noise(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const u = fade(fx), v = fade(fz);
    const a = hash(ix, iz);
    const b = hash(ix + 1, iz);
    const c = hash(ix, iz + 1);
    const d = hash(ix + 1, iz + 1);
    return (a + (b - a) * u) + ((c - a) + (a - b - c + d) * u) * v;
  }

  function fbm(x, z, octaves = 3) {
    let sum = 0, amp = 0.5, freq = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += noise(x * freq, z * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  }

  return { noise, fbm };
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Interpolate course X at any Z along the 6 rings
export function makeCourseSpline(day) {
  const pts = [{ x: day.start.x, y: day.start.y, z: day.start.z }, ...day.rings];
  return function courseX(z) {
    if (z >= pts[0].z) return pts[0].x;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (z <= a.z && z >= b.z) {
        const t = (a.z - z) / Math.max(1, a.z - b.z);
        const s = t * t * (3 - 2 * t);
        return a.x + (b.x - a.x) * s;
      }
    }
    return pts[pts.length - 1].x;
  };
}

// Compute landmark anchor positions deterministically so terrain + props agree 100%
export function computeLandmarkSites(day, courseX) {
  const rng = mulberry32((day.seed ^ 0x517cc1b7) >>> 0);
  const flip = rng() > 0.5 ? 1 : -1;

  const lhZ = -490 - rng() * 90;
  const lhSide = 1;
  const lhX = courseX(lhZ) + lhSide * (185 + rng() * 30);

  const vilZ = -840 - rng() * 140;
  const vilSide = -flip;
  const vilX = courseX(vilZ) + vilSide * (215 + rng() * 45);

  const wmZ = -1260 - rng() * 160;
  const wmSide = flip;
  const wmX = courseX(wmZ) + wmSide * (225 + rng() * 45);

  const pierZ = -340 - rng() * 55;
  const pierSide = -1;
  const pierX = courseX(pierZ) + pierSide * (168 + rng() * 25);

  const keepZ = -1720 - rng() * 140;
  const keepSide = -flip;
  const keepX = courseX(keepZ) + keepSide * (230 + rng() * 45);

  const sites = {
    lighthouse: { x: lhX, z: lhZ, r: 92, plateau: 26 },
    village:    { x: vilX, z: vilZ, r: 120, plateau: 20 },
    windmill:   { x: wmX, z: wmZ, r: 105, plateau: 38 },
    pier:       { x: pierX, z: pierZ, r: 78, plateau: 7 },
    keep:       { x: keepX, z: keepZ, r: 110, plateau: 42 },
  };

  // Nudge any landmark pad cleanly clear of course obstacles & safe detour waypoints
  const avoidPts = [];
  if (day.safeWaypoints) {
    for (const wp of day.safeWaypoints) if (wp) avoidPts.push(wp);
  }
  if (day.shortcut && day.shortcut.center) avoidPts.push(day.shortcut.center);

  for (const key of Object.keys(sites)) {
    const s = sites[key];
    const sideDir = s.x >= courseX(s.z) ? 1 : -1;
    for (let pass = 0; pass < 3; pass++) {
      let clash = false;
      for (const pt of avoidPts) {
        if (Math.hypot(s.x - pt.x, s.z - pt.z) < s.r + 58) clash = true;
      }
      if (!clash && day.obstacles && minObstacleClearance(s.x, s.plateau + 10, s.z, day.obstacles) < 48) {
        clash = true;
      }
      if (!clash) break;
      s.x += sideDir * 72;
    }
  }

  return sites;
}

export function createTerrainSampler(day) {
  const { noise, fbm } = makeNoise2D((day.seed ^ 0x85ebca6b) >>> 0);
  const courseX = makeCourseSpline(day);
  const sites = computeLandmarkSites(day, courseX);
  const siteList = Object.values(sites);
  const safeWps = (day.safeWaypoints || []).filter(Boolean);

  function heightAt(x, z) {
    const cx = courseX(z);
    const dx = x - cx;
    const absDx = Math.abs(dx);

    const macro = fbm(x * 0.00085 + 11.3, z * 0.00085 - 7.1, 3);
    const detail = fbm(x * 0.0028 - 4.7, z * 0.0028 + 3.2, 2);

    // Start airfield peninsula (z in [-232, +228])
    const afX = Math.abs(x) / 118;
    const afZ = Math.abs(z + 2) / 242;
    const afDist = Math.hypot(Math.pow(afX, 3.2), Math.pow(afZ, 3.2)) ** (1 / 3.2);
    const airfieldMask = 1 - smoothstep(0.86, 1.24, afDist);

    // Open coastal bay channel along the flight course (z < -248)
    const bayHalfWidth = 158 + (noise(z * 0.0022 + 5, 2.1) - 0.5) * 56;
    const inBayZ = smoothstep(-232, -315, z);
    const seaOpen = smoothstep(-2100, -2900, z);
    const channelWidth = bayHalfWidth + seaOpen * 420;
    let channelMask = (1 - smoothstep(channelWidth * 0.72, channelWidth * 1.48, absDx)) * inBayZ;

    // Keep open turquoise bay water cleanly carved around every safe detour waypoint
    for (let i = 0; i < safeWps.length; i++) {
      const wp = safeWps[i];
      const dw = Math.hypot(x - wp.x, z - wp.z);
      if (dw < 195) {
        const wMask = (1 - smoothstep(90, 195, dw)) * inBayZ;
        if (wMask > channelMask) channelMask = wMask;
      }
    }

    // Scenic low-poly flanking hills & islands
    const flankRise = smoothstep(channelWidth * 0.84, channelWidth + 290, absDx);
    const islandWave = macro * 1.15 + (detail - 0.5) * 0.35;

    let h = -13 + flankRise * (islandWave * 145 - 12);

    // Occasional scenic low emerald sandbar/islet near bay edges
    const isletNoise = noise(x * 0.0038 + 20, z * 0.0038 - 10);
    if (absDx > 95 && absDx < channelWidth * 1.3 && isletNoise > 0.73 && z < -310) {
      h = Math.max(h, (isletNoise - 0.73) * 56);
    }

    // Distant sculpted coastal mountain ridges along the flanks
    const sideDist = Math.max(0, absDx - 760);
    const backDist = Math.max(0, z - 560);
    const farSideDist = Math.max(0, (-z - 2200) * smoothstep(240, 760, absDx));
    const outerDist = Math.max(sideDist, backDist, farSideDist);
    if (outerDist > 0) {
      const mFactor = smoothstep(0, 1080, outerDist);
      const ridge = 1 - Math.abs(fbm(x * 0.00072 + 3.1, z * 0.00072 + 8.4, 3) * 2 - 1);
      h += mFactor * (85 + ridge * ridge * 245);
    }

    // Subtle distant archipelago silhouette islands way out on the far horizon
    if (z < -2500) {
      const farIsl = fbm(x * 0.00095 - 5.2, z * 0.00095 + 1.8, 3);
      if (farIsl > 0.58) {
        h = Math.max(h, (farIsl - 0.58) * 320 * smoothstep(-2500, -3050, z));
      }
    }

    // Carve bay cleanly under course corridor
    h = h * (1 - channelMask * 0.92) + (-10) * (channelMask * 0.92);

    // Sculpt deterministic headland plateaus for each landmark set-piece
    for (let i = 0; i < siteList.length; i++) {
      const s = siteList[i];
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < s.r * 1.6) {
        const blend = 1 - smoothstep(s.r * 0.42, s.r * 1.45, d);
        const target = s.plateau + (detail - 0.5) * 2.4;
        h = h * (1 - blend) + Math.max(h, target) * blend;
      }
    }

    // Flatten coastal airfield peninsula cleanly to y = 2.4
    if (airfieldMask > 0.001) {
      h = h * (1 - airfieldMask) + 2.4 * airfieldMask;
    }

    // Guarantee nothing ever pokes within 24m of any ring
    for (let i = 0; i < day.rings.length; i++) {
      const r = day.rings[i];
      const d = Math.hypot(x - r.x, z - r.z);
      if (d < 95) {
        const cap = Math.min(h, Math.max(-6, r.y - 34));
        const b = 1 - smoothstep(42, 95, d);
        h = h * (1 - b) + cap * b;
      }
    }

    return h;
  }

  return { heightAt, courseX, sites, noise };
}

// Non-uniform spacing helper: denser near 0 / course, wider at far horizon
function makeAxisCoords(minVal, maxVal, count, focusCenter, focusHalf, densityBoost) {
  const samples = 480;
  const cdf = new Float64Array(samples + 1);
  cdf[0] = 0;
  for (let i = 1; i <= samples; i++) {
    const t = (i - 0.5) / samples;
    const v = minVal + (maxVal - minVal) * t;
    const d = (v - focusCenter) / focusHalf;
    const w = 1 + densityBoost * Math.exp(-d * d);
    cdf[i] = cdf[i - 1] + w;
  }
  const total = cdf[samples];
  const out = new Float32Array(count + 1);
  let j = 0;
  for (let i = 0; i <= count; i++) {
    const target = (i / count) * total;
    while (j < samples && cdf[j] < target) j++;
    const prev = j > 0 ? cdf[j - 1] : 0;
    const frac = cdf[j] > prev ? (target - prev) / (cdf[j] - prev) : 0;
    const t = ((j - 1) + frac) / samples;
    out[i] = minVal + (maxVal - minVal) * Math.max(0, Math.min(1, t));
  }
  out[0] = minVal;
  out[count] = maxVal;
  return out;
}

// Fast bilinear lookup into the precomputed terrain height grid (saves ~20k FBM calls for water!)
function makeGridSampler(xs, zs, H, nx, nz) {
  const minX = xs[0], maxX = xs[nx];
  const minZ = zs[0], maxZ = zs[nz];
  function findIdx(arr, n, val) {
    let lo = 0, hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (arr[mid] <= val) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
  return function sampleHeight(x, z) {
    if (x <= minX || x >= maxX || z <= minZ || z >= maxZ) return -14;
    const ix = findIdx(xs, nx, x);
    const iz = findIdx(zs, nz, z);
    const tx = (x - xs[ix]) / Math.max(1e-5, xs[ix + 1] - xs[ix]);
    const tz = (z - zs[iz]) / Math.max(1e-5, zs[iz + 1] - zs[iz]);
    const row0 = iz * (nx + 1) + ix;
    const row1 = row0 + (nx + 1);
    const h0 = H[row0] + (H[row0 + 1] - H[row0]) * tx;
    const h1 = H[row1] + (H[row1 + 1] - H[row1]) * tx;
    return h0 + (h1 - h0) * tz;
  };
}

export function buildTerrain(day, theme, sampler, quality = getQualityPreset('high')) {
  const { heightAt, noise } = sampler;
  const group = new THREE.Group();

  const nx = quality.terrainNx;
  const nz = quality.terrainNz;
  const xs = makeAxisCoords(-2100, 2100, nx, 0, 560, 2.8);
  const zs = makeAxisCoords(-3400, 860, nz, -950, 950, 2.4);

  const H = new Float32Array((nx + 1) * (nz + 1));
  for (let iz = 0; iz <= nz; iz++) {
    const z = zs[iz];
    const rowOff = iz * (nx + 1);
    for (let ix = 0; ix <= nx; ix++) {
      H[rowOff + ix] = heightAt(xs[ix], z);
    }
  }

  const triCount = nx * nz * 2;
  const positions = new Float32Array(triCount * 9);
  const colors = new Float32Array(triCount * 9);

  const cSand = new THREE.Color(theme.sand);
  const cSandDark = new THREE.Color(theme.sandDark);
  const cGrassA = new THREE.Color(theme.grassA);
  const cGrassB = new THREE.Color(theme.grassB);
  const cGrassC = new THREE.Color(theme.grassC);
  const cFieldGold = new THREE.Color(theme.fieldGold);
  const cFieldSage = new THREE.Color(theme.fieldSage);
  const cRock = new THREE.Color(theme.rock);
  const cRockDark = new THREE.Color(theme.rockDark);
  const cSummit = new THREE.Color(theme.summit);
  const cSeabed = new THREE.Color(theme.waterDeep).multiplyScalar(0.75);
  const tmpCol = new THREE.Color();

  let ptr = 0;
  function emitTri(ax, ay, az, bx, by, bz, cx, cy, cz, triIdx) {
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const nxv = e1y * e2z - e1z * e2y;
    const nyv = e1z * e2x - e1x * e2z;
    const nzv = e1x * e2y - e1y * e2x;
    const nLen = Math.hypot(nxv, nyv, nzv) || 1;
    const slope = nyv / nLen;

    const mx = (ax + bx + cx) * (1 / 3);
    const my = (ay + by + cy) * (1 / 3);
    const mz = (az + bz + cz) * (1 / 3);

    const facetHash = Math.sin(triIdx * 12.9898 + 78.233) * 43758.5453;
    const fRand = facetHash - Math.floor(facetHash);
    const patch = noise(mx * 0.0034 + 3.7, mz * 0.0034 - 9.2);
    const meadow = noise(mx * 0.0075 - 1.4, mz * 0.0075 + 5.1);

    const onAirfieldDeck = Math.abs(mx) < 92 && mz > -196 && mz < 192 && my > 2.1;

    if (my < -1.5) {
      tmpCol.copy(cSeabed);
    } else if (my < 3.6 && !onAirfieldDeck) {
      tmpCol.copy(cSand).lerp(cSandDark, smoothstep(1.8, 0.2, my) * 0.3 + fRand * 0.1);
    } else if (my > 170 && slope > 0.56) {
      tmpCol.copy(cSummit);
    } else if (slope < 0.74 || my > 118) {
      tmpCol.copy(cRock).lerp(cRockDark, (1 - slope) * 0.55 + fRand * 0.14);
      if (my > 145) tmpCol.lerp(cSummit, smoothstep(145, 195, my) * 0.75);
    } else {
      if (patch > 0.74 && my > 7 && my < 46 && Math.abs(mx) > 135) {
        tmpCol.copy(cFieldGold).lerp(cFieldSage, smoothstep(0.74, 0.86, patch) < 0.5 ? 0.25 : 0.0);
      } else {
        tmpCol.copy(cGrassA).lerp(cGrassB, smoothstep(0.32, 0.72, meadow));
        if (meadow < 0.34) tmpCol.lerp(cGrassC, smoothstep(0.34, 0.15, meadow) * 0.65);
      }
      if (my > 55) tmpCol.lerp(cGrassC, smoothstep(55, 110, my) * 0.32);
      if (onAirfieldDeck) {
        tmpCol.copy(cGrassA).lerp(cGrassB, 0.32);
      }
    }

    const shade = 0.96 + fRand * 0.08;
    const r = tmpCol.r * shade;
    const g = tmpCol.g * shade;
    const b = tmpCol.b * shade;

    positions[ptr]     = ax; positions[ptr + 1] = ay; positions[ptr + 2] = az;
    positions[ptr + 3] = bx; positions[ptr + 4] = by; positions[ptr + 5] = bz;
    positions[ptr + 6] = cx; positions[ptr + 7] = cy; positions[ptr + 8] = cz;

    colors[ptr]     = r; colors[ptr + 1] = g; colors[ptr + 2] = b;
    colors[ptr + 3] = r; colors[ptr + 4] = g; colors[ptr + 5] = b;
    colors[ptr + 6] = r; colors[ptr + 7] = g; colors[ptr + 8] = b;
    ptr += 9;
  }

  let triIdx = 0;
  for (let iz = 0; iz < nz; iz++) {
    const z0 = zs[iz], z1 = zs[iz + 1];
    const row0 = iz * (nx + 1);
    const row1 = row0 + (nx + 1);
    for (let ix = 0; ix < nx; ix++) {
      const x0 = xs[ix], x1 = xs[ix + 1];
      const h00 = H[row0 + ix];
      const h10 = H[row0 + ix + 1];
      const h01 = H[row1 + ix];
      const h11 = H[row1 + ix + 1];

      if (((ix + iz) & 1) === 0) {
        emitTri(x0, h00, z0, x0, h01, z1, x1, h10, z0, triIdx++);
        emitTri(x1, h10, z0, x0, h01, z1, x1, h11, z1, triIdx++);
      } else {
        emitTri(x0, h00, z0, x0, h01, z1, x1, h11, z1, triIdx++);
        emitTri(x0, h00, z0, x1, h11, z1, x1, h10, z0, triIdx++);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    flatShading: true,
  });
  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = quality.shadows;
  freezeStatic(terrainMesh);
  group.add(terrainMesh);

  // ---- Stylized Coastal Water (samples precomputed terrain grid for fast build!) ----
  const gridHeightAt = makeGridSampler(xs, zs, H, nx, nz);
  const water = buildWater(theme, gridHeightAt, quality);
  group.add(water.mesh);

  // ---- Course Terrain Obstacles & Deliberate Shortcut Formations (1-2 draw calls!) ----
  const obstaclesMesh = buildCourseObstacles(day, theme, quality);
  if (obstaclesMesh) group.add(obstaclesMesh);

  // ---- Airfield Peninsula (merged static geometry: 5 draw calls instead of ~45!) ----
  const airfield = buildAirfield(day, theme, quality);
  group.add(airfield.group);

  return {
    group,
    update(t) {
      water.update(t);
      airfield.update(t);
    },
  };
}

// Build sculpted low-poly coastal rock formations from day.obstacles in Swoopel's diorama style.
// Visual silhouettes stay flush/inside the exact physics primitives so "what you see is what you hit".
function buildCourseObstacles(day, theme, quality) {
  if (!day.obstacles || !day.obstacles.length) return null;

  const group = new THREE.Group();
  const rng = mulberry32((day.seed ^ 0x6a09e667) >>> 0);
  const rockParts = [];
  const accentParts = [];

  const cRockLight = new THREE.Color(theme.rock).lerp(new THREE.Color(theme.summit), 0.28);
  const cRock = new THREE.Color(theme.rock).lerp(new THREE.Color(theme.sand), 0.14);
  const cRockDark = new THREE.Color(theme.rockDark).lerp(new THREE.Color(theme.rock), 0.22);
  const cSand = new THREE.Color(theme.sand);
  const cSandDark = new THREE.Color(theme.sandDark);
  const cGrassA = new THREE.Color(theme.grassA);
  const cGrassB = new THREE.Color(theme.grassB);
  const cGrassC = new THREE.Color(theme.grassC);
  const cSummit = new THREE.Color(theme.summit);
  const tmpCol = new THREE.Color();

  function hash3(x, y, z, s) {
    const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + s * 19.19) * 43758.5453;
    return h - Math.floor(h);
  }

  function paintCoastalRock(geo, obs, worldYOffset, worldYTop, hasCapGrass, isLintel) {
    const ni = geo.index ? geo.toNonIndexed() : geo;
    if (ni !== geo) geo.dispose();
    const pos = ni.attributes.position;
    const count = pos.count;
    const cols = new Float32Array(count * 3);

    for (let i = 0; i < count; i += 3) {
      const ax = pos.getX(i), ay = pos.getY(i), az = pos.getZ(i);
      const bx = pos.getX(i + 1), by = pos.getY(i + 1), bz = pos.getZ(i + 1);
      const cx = pos.getX(i + 2), cy = pos.getY(i + 2), cz = pos.getZ(i + 2);

      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const len = Math.hypot(nx, ny, nz) || 1;
      const upDot = ny / len;

      const mx = (ax + bx + cx) / 3;
      const my = (ay + by + cy) / 3 + worldYOffset;
      const mz = (az + bz + cz) / 3;
      const fRand = hash3(mx * 0.17, my * 0.17, mz * 0.17, obs.cx + obs.cz);

      if (hasCapGrass && upDot > (isLintel ? 0.68 : 0.48) && my > (isLintel ? worldYTop - 18 : 22)) {
        // Lush low-poly coastal emerald meadow cap & terraced grassy shoulders
        tmpCol.copy(cGrassA).lerp(cGrassB, fRand * 0.72);
        if (upDot < 0.68) tmpCol.lerp(cGrassC, 0.35);
      } else if (my < 3.2 && !isLintel) {
        // Crisp warm coastal sand beach & wet rock shoreline skirt
        if (my < 2.2 && upDot > 0.25) {
          tmpCol.copy(cSand).lerp(cSandDark, fRand * 0.25);
        } else {
          tmpCol.copy(cSandDark).lerp(cRock, smoothstep(0.0, 3.2, my) * 0.85);
        }
      } else if (upDot < -0.45) {
        // Deeper shaded underside inside stone arch / bridge vault for crisp depth readability
        tmpCol.copy(cRockDark).multiplyScalar(0.84);
      } else {
        // Warm faceted coastal limestone cliff strata
        const strata = 0.5 + 0.5 * Math.sin(my * 0.13 + mx * 0.025 + obs.cz * 0.02);
        tmpCol.copy(cRock).lerp(cRockLight, strata * 0.55);
        tmpCol.lerp(cRockDark, (1 - Math.abs(upDot)) * 0.22 + (1 - strata) * 0.28);
        if (my > worldYTop - 22 && !isLintel) {
          tmpCol.lerp(cSummit, smoothstep(worldYTop - 26, worldYTop + 4, my) * 0.32);
        }
      }

      const shade = 0.94 + fRand * 0.12;
      const r = tmpCol.r * shade;
      const g = tmpCol.g * shade;
      const b = tmpCol.b * shade;
      for (let j = 0; j < 3; j++) {
        const o = (i + j) * 3;
        cols[o] = r; cols[o + 1] = g; cols[o + 2] = b;
      }
    }
    ni.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return ni;
  }

  const subdiv = quality.obstacleSubdiv; // 2 high, 1 med, 0 low
  const sc = day.shortcut;

  for (let i = 0; i < day.obstacles.length; i++) {
    const obs = day.obstacles[i];
    const isLintel = obs.role === 'shortcut-lintel';
    const isSill = obs.role === 'shortcut-sill';
    const isSafeWall = obs.id.includes('safe');

    if (obs.kind === 'box') {
      const segX = Math.max(2, Math.min(subdiv >= 2 ? 7 : subdiv === 1 ? 4 : 3, Math.round(obs.hx / 18)));
      const segY = subdiv >= 2 ? 4 : subdiv === 1 ? 3 : 2;
      const segZ = subdiv >= 2 ? 2 : 1;
      const raw = new THREE.BoxGeometry(obs.hx * 2, obs.hy * 2, obs.hz * 2, segX, segY, segZ);

      const pAttr = raw.attributes.position;
      const scSafeSign = sc ? sc.safeSide : -1;

      for (let v = 0; v < pAttr.count; v++) {
        let vx = pAttr.getX(v);
        let vy = pAttr.getY(v);
        let vz = pAttr.getZ(v);

        const ux = vx / Math.max(1, obs.hx); // -1 .. +1 along wall length
        const ny = (vy + obs.hy) / Math.max(1, obs.hy * 2); // 0 bottom .. 1 top
        const worldY = obs.cy + vy;

        if (!isLintel && !isSill) {
          // Determine which end faces the open bay (sloped coastal headland nose) vs gap/headland
          const isOuterEnd = isSafeWall
            ? (ux * scSafeSign > 0.35)
            : (obs.role === 'spur' && Math.abs(ux) > 0.45);
          const nearGapEdge = obs.group === 'shortcut' && (
            (isSafeWall && ux * scSafeSign < -0.78) ||
            (!isSafeWall && ux * (-scSafeSign) < -0.78)
          );

          // Sculpted coastal mountain profile: wide sturdy base tapering cleanly toward a craggy green ridge
          const slopeTaperZ = 1 - Math.pow(ny, 1.25) * 0.48;
          vz *= slopeTaperZ;

          // Organic peaked ridgeline along the top (stays <= obs.hy so physics matches visual!)
          if (ny > 0.25) {
            const crestWave =
              0.5 * Math.sin(ux * 2.8 + i * 1.9) +
              0.3 * Math.cos(ux * 5.2 - i * 1.1) +
              0.2 * Math.sin(ux * 1.3 + 0.7);
            let drop = (0.5 - crestWave * 0.5) * Math.min(28, obs.hy * 0.28);
            // Taper the seaward headland tip down smoothly into a scenic green promontory
            if (isOuterEnd) {
              const tipT = smoothstep(0.35, 1.0, Math.abs(ux));
              drop += tipT * tipT * Math.min(54, obs.hy * 0.52);
              vx -= Math.sign(vx) * tipT * ny * Math.min(18, obs.hx * 0.22);
            }
            // Keep gap edge tall enough to anchor the arch lintel cleanly
            if (nearGapEdge) drop *= 0.25;
            vy -= drop * smoothstep(0.25, 1.0, ny);
          }

          // Organic craggy rock faceting across interior faces (breaks up rectangular box grid!)
          if (!nearGapEdge) {
            const h1 = hash3(Math.round(vx * 0.2), Math.round(vy * 0.2), Math.round(vz * 0.2), i + 1) - 0.5;
            const h2 = hash3(Math.round(vx * 0.2), Math.round(vy * 0.2), Math.round(vz * 0.2), i + 17) - 0.5;
            vx += h1 * Math.min(6.5, obs.hx * 0.08) * (1 - Math.abs(ux) * 0.85);
            vz += h2 * Math.min(5.2, obs.hz * 0.28) * smoothstep(0.05, 0.85, ny);
            vy += h1 * 4.5 * (ny > 0.1 && ny < 0.95 ? 1 : 0);
          } else {
            // Subtle rock bevel along gap face (strictly inward so gap never shrinks!)
            const h3 = hash3(Math.round(vy * 0.25), Math.round(vz * 0.25), 0, i + 9) - 0.5;
            vz += h3 * 2.4;
          }

          // Flare shoreline rock/sand base gently at water level (y < 6)
          if (worldY < 6 && !nearGapEdge) {
            vz *= 1.24;
          }
        } else if (isLintel) {
          // Natural arched stone bridge / sea-arch crown: thicker at the abutments, gracefully vaulted in middle
          const archCurve = 1 - ux * ux; // 1 at center, 0 at ends
          if (vy < 0) {
            // Slight upward arch vault on underside (increases clearance slightly, never decreases it!)
            vy += archCurve * 4.5;
          } else {
            // Sculpted sloped grassy ridge crown over the arch
            vz *= 0.58;
            vy -= (1 - archCurve) * 6.0 + (hash3(Math.round(vx * 0.2), 1, 1, i) - 0.5) * 4.0;
          }
        } else if (isSill) {
          // Rugged submerged reef shelf under the gap
          if (vy > 0) {
            vz *= 0.72;
            const dip = 1 - ux * ux;
            vy -= dip * 4.0;
          } else {
            vz *= 1.18;
          }
        }

        pAttr.setXYZ(v, vx, vy, vz);
      }

      const colored = paintCoastalRock(raw, obs, obs.cy, obs.cy + obs.hy, obs.capGrass, isLintel);
      rockParts.push({
        geo: colored,
        pos: [obs.cx, obs.cy, obs.cz],
        rot: [0, obs.rotY, 0],
      });

      // Natural sandy beach / coastal rock shelf collar around water base
      if (obs.cy - obs.hy < 2 && !isLintel && !isSill && subdiv >= 1) {
        const baseGeo = new THREE.CylinderGeometry(1, 1.18, 6.5, 8, 1, false);
        baseGeo.scale(obs.hx * 0.98, 1, obs.hz * 1.32);
        const baseCol = paintCoastalRock(baseGeo, obs, 0.2, 4, false, false);
        rockParts.push({
          geo: baseCol,
          pos: [obs.cx, 0.2, obs.cz],
          rot: [0, obs.rotY, 0],
        });
      }
    } else if (obs.kind === 'cylinder') {
      const h = obs.yMax - obs.yMin;
      const radialSegs = subdiv >= 2 ? (obs.sides || 8) : subdiv === 1 ? 7 : 6;
      const heightSegs = subdiv >= 2 ? 4 : subdiv === 1 ? 3 : 2;
      const raw = new THREE.CylinderGeometry(obs.rTop * 0.88, obs.rBottom, h, radialSegs, heightSegs, false);

      const pAttr = raw.attributes.position;
      for (let v = 0; v < pAttr.count; v++) {
        let vx = pAttr.getX(v);
        let vy = pAttr.getY(v);
        let vz = pAttr.getZ(v);
        const ny = (vy + h * 0.5) / Math.max(1, h);
        const rad = Math.hypot(vx, vz);
        if (rad > 0.5) {
          const ang = Math.atan2(vz, vx);
          const crag = 0.84 + hash3(Math.cos(ang) * 2, ny * 4, Math.sin(ang) * 2, i * 3.7) * 0.16;
          // Flared coastal islet base near waterline, tapered craggy spire toward summit
          const profile = ny < 0.18 ? 1.0 + (0.18 - ny) * 0.9 : 1.0 - Math.pow(ny, 1.5) * 0.12;
          vx *= crag * profile;
          vz *= crag * profile;
        } else if (vy > 0) {
          // Slightly peaked low-poly emerald summit on top of sea stacks
          vy -= 2.5;
        }
        pAttr.setXYZ(v, vx, vy, vz);
      }

      const cy = (obs.yMin + obs.yMax) * 0.5;
      const colored = paintCoastalRock(raw, obs, cy, obs.yMax, obs.capGrass, false);
      rockParts.push({
        geo: colored,
        pos: [obs.cx, cy, obs.cz],
        rot: [0, rng() * Math.PI * 2, 0],
      });
    }
  }

  // ---- Subtle Coastal Shortcut Markers (coral & cream beacon pennants framing the gap) ----
  if (sc) {
    const cosR = Math.cos(sc.rotY);
    const sinR = Math.sin(sc.rotY);
    const scToWorld = (lx, ly, lz) => [
      sc.center.x + lx * cosR + lz * sinR,
      ly,
      sc.center.z - lx * sinR + lz * cosR,
    ];
    const markerOffset = sc.gapWidth * 0.5 + 2.4;
    const faceZ = sc.wallDepth * 0.44;
    const markerY = sc.center.y;

    for (const side of [-1, 1]) {
      for (const end of [1, -1]) {
        accentParts.push({
          geo: new THREE.BoxGeometry(1.8, 13.0, 1.4),
          color: theme.ringAccent,
          pos: scToWorld(side * markerOffset, markerY, end * faceZ),
          rot: [0, sc.rotY, 0],
        });
        accentParts.push({
          geo: new THREE.BoxGeometry(2.2, 3.8, 1.8),
          color: theme.ringInner,
          pos: scToWorld(side * markerOffset, markerY, end * faceZ),
          rot: [0, sc.rotY, 0],
        });
      }
    }
  }

  if (rockParts.length > 0) {
    const rockGeo = mergeColoredParts(rockParts);
    const rockMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
      flatShading: true,
    });
    const rockMesh = new THREE.Mesh(rockGeo, rockMat);
    rockMesh.castShadow = quality.shadows;
    rockMesh.receiveShadow = quality.shadows;
    freezeStatic(rockMesh);
    group.add(rockMesh);
  }

  if (accentParts.length > 0) {
    const accGeo = mergeColoredParts(accentParts);
    const accMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.45,
      emissive: theme.ringAccent,
      emissiveIntensity: 0.16 + theme.nightFactor * 0.35,
      flatShading: true,
    });
    const accMesh = new THREE.Mesh(accGeo, accMat);
    freezeStatic(accMesh);
    group.add(accMesh);
  }

  freezeStatic(group);
  return group;
}

function buildWater(theme, heightAt, quality) {
  const nx = quality.waterNx;
  const nz = quality.waterNz;
  const xs = makeAxisCoords(-4200, 4200, nx, 0, 580, 3.4);
  const zs = makeAxisCoords(-5200, 1800, nz, -900, 960, 2.8);

  const vertCount = (nx + 1) * (nz + 1);
  const positions = new Float32Array(vertCount * 3);
  const depths = new Float32Array(vertCount);
  const indices = new Uint32Array(nx * nz * 6);

  for (let iz = 0; iz <= nz; iz++) {
    const z = zs[iz];
    const rowOff = iz * (nx + 1);
    for (let ix = 0; ix <= nx; ix++) {
      const idx = rowOff + ix;
      const x = xs[ix];
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = 0;
      positions[idx * 3 + 2] = z;
      depths[idx] = -heightAt(x, z);
    }
  }

  let ip = 0;
  for (let iz = 0; iz < nz; iz++) {
    const row = iz * (nx + 1);
    for (let ix = 0; ix < nx; ix++) {
      const a = row + ix;
      const b = a + 1;
      const c = a + (nx + 1);
      const d = c + 1;
      indices[ip++] = a; indices[ip++] = c; indices[ip++] = b;
      indices[ip++] = b; indices[ip++] = c; indices[ip++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  const tier = quality.waterTier;
  const sunVec = new THREE.Vector3(...theme.sunDir).normalize();

  const vertexShader = tier >= 2 ? `
    attribute float aDepth;
    uniform float uTime;
    varying float vDepth;
    varying vec3 vWorldPos;
    varying float vWave;
    void main() {
      vec3 p = position;
      float wave = sin(p.x * 0.032 + uTime * 1.15) * cos(p.z * 0.028 - uTime * 0.85) * 0.28
                 + sin((p.x + p.z) * 0.017 + uTime * 0.7) * 0.18;
      p.y += wave * smoothstep(0.0, 4.0, aDepth);
      vDepth = aDepth;
      vWave = wave;
      vec4 wp = modelMatrix * vec4(p, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  ` : `
    attribute float aDepth;
    varying float vDepth;
    varying vec3 vWorldPos;
    void main() {
      vDepth = aDepth;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `;

  const fragmentShader = tier >= 2 ? `
    uniform float uTime;
    uniform vec3 uDeep;
    uniform vec3 uMid;
    uniform vec3 uShallow;
    uniform vec3 uFoam;
    uniform vec3 uSunColor;
    uniform vec3 uSunDir;
    uniform vec3 uFogColor;
    uniform float uFogNear;
    uniform float uFogFar;
    varying float vDepth;
    varying vec3 vWorldPos;
    varying float vWave;

    void main() {
      float d = max(0.0, vDepth);
      float shallowMix = 1.0 - smoothstep(0.2, 6.2, d);
      float midMix = 1.0 - smoothstep(4.0, 12.5, d);
      vec3 col = mix(uDeep, uMid, midMix);
      col = mix(col, uShallow, shallowMix * 0.9);

      float ripple = sin(vWorldPos.x * 0.052 + uTime * 1.1 + sin(vWorldPos.z * 0.025))
                   * cos(vWorldPos.z * 0.046 - uTime * 0.8);
      col += vec3(0.02, 0.036, 0.042) * smoothstep(0.4, 0.95, ripple);

      float edgeJitter = sin(vWorldPos.x * 0.08 + vWorldPos.z * 0.07 + uTime * 1.4) * 0.25;
      float foam = (1.0 - smoothstep(0.0, 1.35 + edgeJitter, d)) * 0.72;
      col = mix(col, uFoam, clamp(foam, 0.0, 0.78));

      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      vec3 n = normalize(vec3(ripple * 0.06, 1.0, vWave * 0.1));
      vec3 halfV = normalize(uSunDir + viewDir);
      float spec = pow(max(dot(n, halfV), 0.0), 48.0);
      col += uSunColor * spec * 0.34;

      float dist = length(cameraPosition - vWorldPos);
      float fogFactor = smoothstep(uFogNear, uFogFar, dist);
      col = mix(col, uFogColor, fogFactor);

      gl_FragColor = vec4(col, 1.0);
    }
  ` : tier === 1 ? `
    uniform float uTime;
    uniform vec3 uDeep;
    uniform vec3 uMid;
    uniform vec3 uShallow;
    uniform vec3 uFoam;
    uniform vec3 uFogColor;
    uniform float uFogNear;
    uniform float uFogFar;
    varying float vDepth;
    varying vec3 vWorldPos;

    void main() {
      float d = max(0.0, vDepth);
      float shallowMix = 1.0 - smoothstep(0.2, 6.2, d);
      float midMix = 1.0 - smoothstep(4.0, 12.5, d);
      vec3 col = mix(uDeep, uMid, midMix);
      col = mix(col, uShallow, shallowMix * 0.9);

      float ripple = sin(vWorldPos.x * 0.048 + uTime * 0.9) * cos(vWorldPos.z * 0.044 - uTime * 0.7);
      col += vec3(0.015, 0.026, 0.032) * smoothstep(0.45, 0.95, ripple);

      float foam = (1.0 - smoothstep(0.0, 1.35, d)) * 0.68;
      col = mix(col, uFoam, clamp(foam, 0.0, 0.75));

      float dist = length(cameraPosition - vWorldPos);
      col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, dist));
      gl_FragColor = vec4(col, 1.0);
    }
  ` : `
    uniform vec3 uDeep;
    uniform vec3 uMid;
    uniform vec3 uShallow;
    uniform vec3 uFoam;
    uniform vec3 uFogColor;
    uniform float uFogNear;
    uniform float uFogFar;
    varying float vDepth;
    varying vec3 vWorldPos;

    void main() {
      float d = max(0.0, vDepth);
      vec3 col = mix(uDeep, uMid, 1.0 - smoothstep(4.0, 12.5, d));
      col = mix(col, uShallow, (1.0 - smoothstep(0.2, 6.0, d)) * 0.88);
      col = mix(col, uFoam, (1.0 - smoothstep(0.0, 1.25, d)) * 0.65);
      float dist = length(cameraPosition - vWorldPos);
      col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, dist));
      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(theme.waterDeep) },
      uMid: { value: new THREE.Color(theme.waterMid) },
      uShallow: { value: new THREE.Color(theme.waterShallow) },
      uFoam: { value: new THREE.Color(theme.waterFoam) },
      uSunColor: { value: new THREE.Color(theme.sunColor) },
      uSunDir: { value: sunVec },
      uFogColor: { value: new THREE.Color(theme.fogColor) },
      uFogNear: { value: theme.fogNear },
      uFogFar: { value: theme.fogFar },
    },
    vertexShader,
    fragmentShader,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.0;
  freezeStatic(mesh);
  return {
    mesh,
    update(t) { if (tier >= 1) mat.uniforms.uTime.value = t; },
  };
}

function buildAirfield(day, theme, quality) {
  const group = new THREE.Group();
  const baseY = 2.4;

  const C_TARMAC = 0x1b2b38;
  const C_APRON = 0x2a3b48;
  const C_CREAM = 0xf4efe4;
  const C_CORAL = 0xff5a36;
  const C_TEAL = 0x1e6e78;
  const C_INK = 0x182630;
  const C_WOOD = 0xc28f55;

  const flatParts = [];
  const castParts = [];
  const glassParts = [];

  const pushFlat = (geo, color, x, y, z, rx = 0, ry = 0, rz = 0) => {
    flatParts.push({ geo, color, pos: [x, y, z], rot: [rx, ry, rz] });
  };
  const pushCast = (geo, color, x, y, z, rx = 0, ry = 0, rz = 0) => {
    castParts.push({ geo, color, pos: [x, y, z], rot: [rx, ry, rz] });
  };

  // Runway slabs, stripes, dashes, threshold keys & aprons (receiveShadow only)
  pushFlat(new THREE.BoxGeometry(46, 1.6, 376), C_APRON, 0, baseY - 0.65, -2);
  pushFlat(new THREE.BoxGeometry(44, 0.24, 372), C_TARMAC, 0, baseY + 0.08, -2);
  for (const sx of [-20.2, 20.2]) {
    pushFlat(new THREE.BoxGeometry(1.1, 0.28, 360), C_CREAM, sx, baseY + 0.1, -2);
  }
  pushFlat(new THREE.BoxGeometry(2.2, 0.29, 326), C_CORAL, 0, baseY + 0.105, -2);
  for (let i = 0; i < 8; i++) {
    pushFlat(new THREE.BoxGeometry(1.1, 0.30, 18), C_CREAM, 0, baseY + 0.11, 138 - i * 40);
  }
  for (const tz of [170, -174]) {
    for (let i = -2; i <= 2; i++) {
      if (i === 0) continue;
      pushFlat(new THREE.BoxGeometry(2.4, 0.30, 16), C_CREAM, i * 6.5, baseY + 0.11, tz);
    }
  }
  pushFlat(new THREE.BoxGeometry(62, 0.22, 54), C_APRON, -52, baseY + 0.06, -42);
  pushFlat(new THREE.BoxGeometry(48, 0.22, 46), C_APRON, 46, baseY + 0.06, -24);

  // Quonset Hangar (-X side)
  const hx = -74, hz = -44;
  pushCast(new THREE.BoxGeometry(28, 9.5, 22), C_CREAM, hx, baseY + 4.75, hz);
  pushCast(new THREE.BoxGeometry(28.4, 1.6, 22.4), C_CORAL, hx, baseY + 6.8, hz);
  const roofGeo = new THREE.CylinderGeometry(11.6, 11.6, 29.2, 10, 1, false, 0, Math.PI);
  roofGeo.rotateZ(Math.PI / 2);
  roofGeo.rotateY(Math.PI / 2);
  pushCast(roofGeo, C_TEAL, hx, baseY + 9.4, hz);
  pushCast(new THREE.BoxGeometry(1.2, 7.6, 15.5), C_INK, hx + 13.8, baseY + 3.8, hz);
  pushCast(new THREE.BoxGeometry(0.6, 7.8, 3.2), C_TEAL, hx + 14.3, baseY + 3.9, hz - 9.0);
  pushCast(new THREE.BoxGeometry(0.6, 7.8, 3.2), C_TEAL, hx + 14.3, baseY + 3.9, hz + 9.0);

  // Fuel tank + crates
  const tankGeo = new THREE.CylinderGeometry(2.1, 2.1, 7.5, 8);
  tankGeo.rotateX(Math.PI / 2);
  pushCast(tankGeo, C_CORAL, hx + 2, baseY + 2.6, hz - 18);
  pushCast(new THREE.BoxGeometry(2.6, 1.4, 2.6), C_INK, hx + 2, baseY + 0.7, hz - 15.5);
  pushCast(new THREE.BoxGeometry(2.6, 1.4, 2.6), C_INK, hx + 2, baseY + 0.7, hz - 20.5);
  pushCast(new THREE.BoxGeometry(2.4, 2.2, 2.4), C_WOOD, hx + 11, baseY + 1.1, hz + 15);
  pushCast(new THREE.BoxGeometry(1.8, 1.8, 1.8), C_WOOD, hx + 13.5, baseY + 0.9, hz + 17.5);
  pushCast(new THREE.BoxGeometry(1.6, 1.6, 1.6), C_WOOD, hx + 11.2, baseY + 2.9, hz + 15.2, 0, 0.3, 0);

  // Control Tower + Clubhouse (+X side)
  const tx = 62, tz = -18;
  pushCast(new THREE.BoxGeometry(20, 7.2, 16), C_CREAM, tx + 10, baseY + 3.6, tz - 12);
  pushCast(new THREE.BoxGeometry(22, 1.2, 18), C_TEAL, tx + 10, baseY + 7.7, tz - 12);
  glassParts.push({ geo: new THREE.BoxGeometry(14, 2.6, 16.4), pos: [tx + 10, baseY + 4.4, tz - 12] });

  pushCast(new THREE.CylinderGeometry(3.1, 4.4, 18, 6), C_CREAM, tx, baseY + 9, tz);
  pushCast(new THREE.CylinderGeometry(3.8, 3.6, 1.5, 6), C_CORAL, tx, baseY + 14.5, tz);
  glassParts.push({ geo: new THREE.CylinderGeometry(5.8, 4.2, 4.4, 6), pos: [tx, baseY + 20.2, tz] });
  pushCast(new THREE.CylinderGeometry(6.4, 6.2, 1.1, 6), C_INK, tx, baseY + 22.8, tz);
  pushCast(new THREE.CylinderGeometry(0.18, 0.25, 3.4, 5), C_INK, tx, baseY + 24.8, tz);

  // Windsock pole
  const wsX = -32, wsZ = -135;
  pushCast(new THREE.CylinderGeometry(0.16, 0.22, 10.5, 6), C_CREAM, wsX, baseY + 5.25, wsZ);

  const staticMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.78, flatShading: true,
  });
  const flatMesh = new THREE.Mesh(mergeColoredParts(flatParts), staticMat);
  flatMesh.receiveShadow = quality.shadows;
  freezeStatic(flatMesh);
  group.add(flatMesh);

  const castMesh = new THREE.Mesh(mergeColoredParts(castParts), staticMat);
  castMesh.castShadow = quality.shadows;
  castMesh.receiveShadow = quality.shadows;
  freezeStatic(castMesh);
  group.add(castMesh);

  const glassGlow = theme.nightFactor > 0.3
    ? new THREE.MeshStandardMaterial({ color: 0xffe49e, emissive: 0xffb84d, emissiveIntensity: theme.nightFactor * 1.1, roughness: 0.3, flatShading: true })
    : new THREE.MeshStandardMaterial({ color: 0x274659, roughness: 0.25, metalness: 0.2, flatShading: true });
  const glassMesh = new THREE.Mesh(mergeSimpleGeos(glassParts), glassGlow);
  freezeStatic(glassMesh);
  group.add(glassMesh);

  // Blinking red tower beacon
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.75, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0xff4422 })
  );
  beacon.position.set(tx, baseY + 26.8, tz);
  group.add(beacon);

  // Animated windsock (merged 3 segments into 1 mesh!)
  const sockParts = [];
  const sockCols = [C_CORAL, C_CREAM, C_CORAL];
  for (let i = 0; i < 3; i++) {
    sockParts.push({
      geo: new THREE.CylinderGeometry(0.75 - i * 0.16, 0.92 - i * 0.16, 1.35, 7),
      color: sockCols[i],
      pos: [1.1 + i * 1.25, -i * 0.12, 0],
      rot: [0, 0, -Math.PI / 2],
    });
  }
  const windsockPivot = new THREE.Mesh(mergeColoredParts(sockParts), staticMat);
  windsockPivot.position.set(wsX, baseY + 10.1, wsZ);
  const windDir = day.wind.x >= 0 ? 0 : Math.PI;
  windsockPivot.rotation.y = windDir;
  group.add(windsockPivot);

  // Runway edge lights (1 InstancedMesh)
  const lightCol = theme.nightFactor > 0.25 ? 0xffe296 : 0xe8dfd0;
  const lightMat = new THREE.MeshBasicMaterial({ color: lightCol });
  const lightGeo = new THREE.SphereGeometry(0.55, 5, 4);
  const edgeLights = new THREE.InstancedMesh(lightGeo, lightMat, 24);
  const m4 = new THREE.Matrix4();
  let li = 0;
  for (let i = 0; i < 12; i++) {
    const lz = 165 - i * 32;
    m4.makeTranslation(-23.5, baseY + 0.65, lz);
    edgeLights.setMatrixAt(li++, m4);
    m4.makeTranslation(23.5, baseY + 0.65, lz);
    edgeLights.setMatrixAt(li++, m4);
  }
  edgeLights.instanceMatrix.needsUpdate = true;
  freezeStatic(edgeLights);
  group.add(edgeLights);

  freezeStatic(group);

  return {
    group,
    update(t) {
      const pulse = 0.8 + 0.45 * Math.max(0, Math.sin(t * 4.2));
      beacon.scale.setScalar(pulse);
      windsockPivot.rotation.y = windDir + Math.sin(t * 3.1) * 0.16;
      windsockPivot.rotation.z = Math.sin(t * 4.4) * 0.08;
    },
  };
}
