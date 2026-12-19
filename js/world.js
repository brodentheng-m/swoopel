// Swoopel — art-directed low-poly coastal diorama world builder.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTES, mulberry32 } from './physics.js';
import { getTheme } from './palettes.js';
import { getQualityPreset, freezeStatic } from './geo.js';
import { buildPlane } from './plane.js';
import { createTerrainSampler, buildTerrain } from './terrain.js';
import { buildPropsAndLandmarks } from './props.js';
import { buildRings } from './rings.js';

let SHARED_SKY_GEO = null;
function getSharedSkyGeo() {
  if (!SHARED_SKY_GEO) {
    SHARED_SKY_GEO = new THREE.SphereGeometry(5400, 28, 16);
    SHARED_SKY_GEO.userData.shared = true;
  }
  return SHARED_SKY_GEO;
}

function buildSkyDome(theme, quality) {
  const sunDir = new THREE.Vector3(...theme.sunDir).normalize();
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(theme.skyTop) },
      uMid: { value: new THREE.Color(theme.skyMid) },
      uHorizon: { value: new THREE.Color(theme.skyHorizon) },
      uSunColor: { value: new THREE.Color(theme.sunColor) },
      uSunHalo: { value: new THREE.Color(theme.sunHalo) },
      uSunDir: { value: sunDir },
      uNight: { value: theme.nightFactor },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uSunHalo;
      uniform vec3 uSunDir;
      uniform float uNight;
      varying vec3 vDir;

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, h));
        col = mix(col, uTop, smoothstep(0.18, 0.78, h));

        float horizonGlow = pow(1.0 - h, 6.0);
        col = mix(col, uHorizon, horizonGlow * 0.45);

        float sunDot = max(dot(d, uSunDir), 0.0);
        float halo = pow(sunDot, 10.0) * 0.36 + pow(sunDot, 64.0) * 0.45;
        float disc = smoothstep(0.9965, 0.9982, sunDot);
        col += uSunHalo * halo * (1.0 - uNight * 0.45);
        col = mix(col, uSunColor * 1.15, disc);

        if (d.y < 0.0) {
          col = mix(uHorizon, uHorizon * 0.92, clamp(-d.y * 4.0, 0.0, 1.0));
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const skyGroup = new THREE.Group();
  const dome = new THREE.Mesh(getSharedSkyGeo(), skyMat);
  freezeStatic(dome);
  skyGroup.add(dome);

  if (theme.stars && quality.stars > 0) {
    const starRng = mulberry32(918273);
    const count = quality.stars;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = starRng() * Math.PI * 2;
      const phi = Math.acos(0.14 + starRng() * 0.86);
      const r = 4900;
      pos[i * 3]     = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xeaf3ff,
      size: theme.nightFactor > 0.8 ? 16 : 10,
      transparent: true,
      opacity: theme.nightFactor > 0.8 ? 0.85 : 0.45,
      fog: false,
      depthWrite: false,
    });
    const stars = new THREE.Points(starGeo, starMat);
    freezeStatic(stars);
    skyGroup.add(stars);
  }

  return skyGroup;
}

// Sculpted flat-shaded cloud puffs rendered in ONE single InstancedMesh (1 draw call instead of ~120!)
function buildClouds(day, theme, quality) {
  const rng = mulberry32((day.seed ^ 0x27d4eb2d) >>> 0);

  const detail = quality.id === 'low' ? 0 : 1;
  const raw = new THREE.IcosahedronGeometry(1, detail);
  const basePuff = raw.index ? raw.toNonIndexed() : raw;
  if (basePuff !== raw) raw.dispose();

  const posAttr = basePuff.attributes.position;
  const cols = new Float32Array(posAttr.count * 3);
  const cTop = new THREE.Color(theme.cloudTop);
  const cBot = new THREE.Color(theme.cloudBottom);
  const tmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i += 3) {
    const my = (posAttr.getY(i) + posAttr.getY(i + 1) + posAttr.getY(i + 2)) / 3;
    const k = Math.max(0, Math.min(1, my * 0.55 + 0.52));
    tmp.copy(cBot).lerp(cTop, k);
    for (let j = 0; j < 3; j++) {
      cols[(i + j) * 3] = tmp.r;
      cols[(i + j) * 3 + 1] = tmp.g;
      cols[(i + j) * 3 + 2] = tmp.b;
    }
  }
  basePuff.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  basePuff.computeVertexNormals();

  const cloudMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: theme.nightFactor > 0.8 ? 0.72 : 0.94,
  });

  const puffRecords = [];
  const cloudCount = quality.clouds;
  for (let i = 0; i < cloudCount; i++) {
    const cx = (rng() * 2 - 1) * 1650;
    const cy = 240 + rng() * 290;
    const cz = 180 - rng() * 2900;
    const puffCount = quality.cloudPuffMin + Math.floor(rng() * quality.cloudPuffRange);
    const speed = 1.4 + rng() * 2.2;
    for (let j = 0; j < puffCount; j++) {
      const t = puffCount > 1 ? (j / (puffCount - 1)) - 0.5 : 0;
      const sx = (36 + (1 - Math.abs(t) * 1.1) * 36) * (0.85 + rng() * 0.35);
      const sy = (11 + (1 - Math.abs(t) * 1.1) * 14) * (0.85 + rng() * 0.3);
      const sz = (24 + (1 - Math.abs(t)) * 22) * (0.85 + rng() * 0.35);
      const ox = t * 92 + (rng() - 0.5) * 20;
      const oy = (1 - Math.abs(t) * 1.4) * 10 + (rng() - 0.5) * 6;
      const oz = (rng() - 0.5) * 28;
      puffRecords.push({ cx, ox, y: cy + oy, z: cz + oz, sx, sy, sz, speed });
    }
  }

  const totalPuffs = puffRecords.length;
  const inst = new THREE.InstancedMesh(basePuff, cloudMat, Math.max(1, totalPuffs));
  inst.frustumCulled = false;

  const baseX = new Float32Array(totalPuffs);
  const offsetX = new Float32Array(totalPuffs);
  const speeds = new Float32Array(totalPuffs);
  const arr = inst.instanceMatrix.array;

  for (let i = 0; i < totalPuffs; i++) {
    const p = puffRecords[i];
    baseX[i] = p.cx;
    offsetX[i] = p.ox;
    speeds[i] = p.speed;
    const o = i * 16;
    arr[o]      = p.sx; arr[o + 1]  = 0;    arr[o + 2]  = 0;    arr[o + 3]  = 0;
    arr[o + 4]  = 0;    arr[o + 5]  = p.sy; arr[o + 6]  = 0;    arr[o + 7]  = 0;
    arr[o + 8]  = 0;    arr[o + 9]  = 0;    arr[o + 10] = p.sz; arr[o + 11] = 0;
    arr[o + 12] = p.cx + p.ox;
    arr[o + 13] = p.y;
    arr[o + 14] = p.z;
    arr[o + 15] = 1;
  }
  inst.instanceMatrix.needsUpdate = true;
  freezeStatic(inst);

  return {
    group: inst,
    update(t) {
      // Update only the X translation element directly in the matrix buffer (zero allocations!)
      for (let i = 0; i < totalPuffs; i++) {
        let cx = baseX[i] + t * speeds[i];
        if (cx > 1800) cx -= 3600;
        arr[i * 16 + 12] = cx + offsetX[i];
      }
      inst.instanceMatrix.needsUpdate = true;
    },
  };
}

export function buildWorld(day, qualityId = 'high') {
  const buildStart = performance.now();
  const quality = getQualityPreset(qualityId);
  const palRaw = PALETTES[day.paletteIdx % PALETTES.length];
  const theme = getTheme(palRaw.id);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(theme.fogColor, theme.fogNear, theme.fogFar);

  // ---- Sky dome ----
  const sky = buildSkyDome(theme, quality);
  scene.add(sky);

  // ---- Curated Diorama Lighting + Soft Shadows ----
  const hemi = new THREE.HemisphereLight(theme.hemiSky, theme.hemiGround, theme.hemiIntensity);
  scene.add(hemi);

  const sunDir = new THREE.Vector3(...theme.sunDir).normalize();
  const sun = new THREE.DirectionalLight(theme.sunColor, theme.sunIntensity);
  sun.position.copy(sunDir).multiplyScalar(620);
  sun.castShadow = quality.shadows;
  if (quality.shadows) {
    sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
    sun.shadow.camera.near = 120;
    sun.shadow.camera.far = 1250;
    const shadowHalf = 195;
    sun.shadow.camera.left = -shadowHalf;
    sun.shadow.camera.right = shadowHalf;
    sun.shadow.camera.top = shadowHalf;
    sun.shadow.camera.bottom = -shadowHalf;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
  }
  scene.add(sun);
  scene.add(sun.target);

  const fill = new THREE.DirectionalLight(theme.fillColor, theme.fillIntensity);
  fill.position.set(-sunDir.x * 400, 260, -sunDir.z * 400);
  scene.add(fill);
  const heroBounce = new THREE.DirectionalLight(0xfff5e0, theme.nightFactor > 0.7 ? 0.28 : 0.48);
  heroBounce.position.set(-180, 140, 320);
  scene.add(heroBounce);

  // ---- Terrain, Water, Course Obstacles & Airfield ----
  const sampler = createTerrainSampler(day);
  const terrain = buildTerrain(day, theme, sampler, quality);
  scene.add(terrain.group);

  // ---- Instanced Flora, Sailboats & Coastal Landmarks ----
  const props = buildPropsAndLandmarks(day, theme, sampler, quality);
  scene.add(props.group);

  // ---- Instanced Stylized Clouds ----
  const clouds = buildClouds(day, theme, quality);
  scene.add(clouds.group);

  // ---- Sculptural Aerial Gates ----
  const ringSystem = buildRings(day, theme, quality);
  scene.add(ringSystem.group);

  // ---- Hero Plane ----
  const plane = buildPlane(theme, quality);
  scene.add(plane.group);
  scene.add(plane.shadow);
  for (const tr of plane.trails) scene.add(tr.line);

  const heroPos = new THREE.Vector3(18, 55, -142);
  const buildMs = performance.now() - buildStart;

  function update(state, t, dt = 1 / 60, isMenu = false) {
    if (isMenu) {
      plane.group.position.set(
        heroPos.x + Math.sin(t * 0.55) * 0.9,
        heroPos.y + Math.sin(t * 0.95) * 0.6,
        heroPos.z + Math.cos(t * 0.45) * 0.7
      );
      plane.group.rotation.set(
        -0.06 + Math.sin(t * 0.8) * 0.025,
        Math.PI * 0.72 + Math.sin(t * 0.35) * 0.06,
        -0.18 + Math.sin(t * 0.65) * 0.04,
        'YXZ'
      );
    } else {
      plane.group.position.set(state.x, state.y, state.z);
      plane.group.rotation.set(state.pitch, -state.heading, -state.bank, 'YXZ');
      if (state.crashed) {
        plane.group.rotation.z = 0.52;
        if (state.crashReason === 'TOUCHED THE GROUND') {
          const gh = Math.max(0.5, sampler.heightAt(state.x, state.z));
          plane.group.position.y = Math.max(gh + 1.1, 2.2);
        }
      }
    }

    plane.updateVisuals(state, t, isMenu, sampler.heightAt);
    terrain.update(t);
    props.update(t);
    clouds.update(t);
    ringSystem.update(state, t, dt, isMenu);

    if (quality.shadows) {
      const focus = plane.group.position;
      sun.target.position.set(focus.x, Math.max(0, focus.y - 30), focus.z - 40);
      sun.position.copy(sun.target.position).addScaledVector(sunDir, 620);
    }
  }

  function dispose() {
    const geos = new Set();
    const mats = new Set();
    const texs = new Set();
    scene.traverse((obj) => {
      if (obj.geometry && !obj.geometry.userData?.shared) geos.add(obj.geometry);
      if (obj.material) {
        const arr = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of arr) {
          mats.add(m);
          if (m.map && !m.map.userData?.shared) texs.add(m.map);
        }
      }
    });
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const tx of texs) tx.dispose();
    if (sun.shadow && sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
  }

  return {
    scene,
    plane,
    rings: ringSystem.gates,
    shadow: plane.shadow,
    sky,
    pal: palRaw,
    theme,
    quality,
    buildMs,
    heroPos,
    heightAt: sampler.heightAt,
    update,
    dispose,
  };
}
