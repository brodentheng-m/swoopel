// Instanced low-poly flora (layered pines, broadleaf trees, bushes, rocks),
// instanced bobbing bay sailboats, and merged handcrafted coastal landmark set-pieces.
import * as THREE from '../vendor/three.module.min.js';
import { mulberry32, minObstacleClearance } from './physics.js';
import { mergeColoredParts, mergeSimpleGeos, freezeStatic, getQualityPreset } from './geo.js';

// Module-level cache for static reusable geometries (never disposed by world.dispose)
let SHARED_GEOS = null;

function getSharedGeos() {
  if (SHARED_GEOS) return SHARED_GEOS;

  // 3-tier layered evergreen pine canopy (openEnded removes 18 invisible bottom-cap tris per pine!)
  const c1 = new THREE.ConeGeometry(4.8, 9.2, 6, 1, true);
  c1.translate(0, 7.6, 0);
  const c2 = new THREE.ConeGeometry(3.8, 8.2, 6, 1, true);
  c2.translate(0, 12.2, 0);
  c2.rotateY(0.5);
  const c3 = new THREE.ConeGeometry(2.5, 6.8, 6, 1, true);
  c3.translate(0, 16.4, 0);
  const pineCanopyGeo = mergeSimpleGeos([c1, c2, c3]);

  const pineTrunkGeo = new THREE.CylinderGeometry(0.65, 1.05, 5.2, 5, 1, true);
  pineTrunkGeo.translate(0, 2.4, 0);

  // Clustered low-poly broadleaf tree canopy
  const a = new THREE.IcosahedronGeometry(4.2, 0);
  a.scale(1.15, 0.92, 1.15);
  a.translate(0, 10.0, 0);
  const b = new THREE.IcosahedronGeometry(3.1, 0);
  b.translate(2.4, 8.6, 1.3);
  const c = new THREE.IcosahedronGeometry(2.9, 0);
  c.translate(-2.2, 9.1, -1.2);
  const leafCanopyGeo = mergeSimpleGeos([a, b, c]);

  const leafTrunkGeo = new THREE.CylinderGeometry(0.6, 1.15, 7.6, 5, 1, true);
  leafTrunkGeo.translate(0, 3.6, 0);

  const rockGeo = new THREE.DodecahedronGeometry(2.2, 0);
  const bushGeo = new THREE.IcosahedronGeometry(2.2, 0);

  // Merged sailboat hull + keel + bow + mast + jib (single vertex-colored geometry for InstancedMesh!)
  const jibShape = new THREE.Shape();
  jibShape.moveTo(0, 0.5);
  jibShape.lineTo(0, 9.2);
  jibShape.lineTo(-4.4, 0.8);
  jibShape.closePath();
  const jibFront = new THREE.ShapeGeometry(jibShape);
  const jibBack = jibFront.clone();
  jibBack.rotateY(Math.PI);

  const boatBodyGeo = mergeColoredParts([
    { geo: new THREE.BoxGeometry(10.5, 2.2, 3.8), color: 0xf6f1e6, pos: [0, 0.7, 0] },
    { geo: new THREE.BoxGeometry(10.8, 0.7, 4.0), color: 0x1a3344, pos: [0, 0.05, 0] },
    { geo: new THREE.ConeGeometry(2.3, 4.2, 4), color: 0xf6f1e6, pos: [7.2, 0.8, 0], rot: [Math.PI / 4, 0, -Math.PI / 2] },
    { geo: new THREE.CylinderGeometry(0.18, 0.24, 13.5, 5), color: 0x6b4a33, pos: [0.4, 7.6, 0] },
    { geo: jibFront, color: 0xfff8ec, pos: [0.2, 2.0, 0] },
    { geo: jibBack, color: 0xfff8ec, pos: [0.2, 2.0, 0] },
  ]);

  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0);
  sailShape.lineTo(0, 11.5);
  sailShape.lineTo(6.2, 0.8);
  sailShape.closePath();
  const boatSailGeo = new THREE.ShapeGeometry(sailShape);
  boatSailGeo.translate(0.6, 2.0, 0);

  // Merged lighthouse double beam cone
  const beam1 = new THREE.ConeGeometry(13, 92, 12, 1, true);
  beam1.rotateZ(-Math.PI / 2);
  beam1.translate(47, 0, 0);
  const beam2 = beam1.clone();
  beam2.rotateY(Math.PI);
  const beamGeo = mergeSimpleGeos([beam1, beam2]);

  // Merged windmill rotating hub + 4 spars + 4 sails
  const hubParts = [];
  const axleGeo = new THREE.CylinderGeometry(1.1, 1.1, 2.4, 6);
  axleGeo.rotateX(Math.PI / 2);
  hubParts.push({ geo: axleGeo, color: 0x7a5033 });
  for (let i = 0; i < 4; i++) {
    const ang = i * (Math.PI / 2);
    const cosA = Math.cos(ang), sinA = Math.sin(ang);
    // Rotate arm local coords around Z by ang
    const sparM = new THREE.Matrix4().makeRotationZ(ang)
      .multiply(new THREE.Matrix4().makeTranslation(0, 9.5, 0));
    hubParts.push({ geo: new THREE.BoxGeometry(0.85, 19, 0.55), color: 0x7a5033, matrix: sparM });
    const clothM = new THREE.Matrix4().makeRotationZ(ang)
      .multiply(new THREE.Matrix4().makeTranslation(2.1, 11.2, 0.2))
      .multiply(new THREE.Matrix4().makeRotationY(0.12));
    hubParts.push({ geo: new THREE.BoxGeometry(3.8, 14.5, 0.25), color: 0xfff6e3, matrix: clothM });
  }
  const windmillHubGeo = mergeColoredParts(hubParts);

  SHARED_GEOS = {
    pineCanopyGeo, pineTrunkGeo, leafCanopyGeo, leafTrunkGeo,
    rockGeo, bushGeo, boatBodyGeo, boatSailGeo, beamGeo, windmillHubGeo,
  };
  for (const g of Object.values(SHARED_GEOS)) g.userData.shared = true;
  return SHARED_GEOS;
}

export function buildPropsAndLandmarks(day, theme, sampler, quality = getQualityPreset('high')) {
  const { heightAt, sites } = sampler;
  const rng = mulberry32((day.seed ^ 0xc2b2ae35) >>> 0);
  const group = new THREE.Group();
  const animators = [];
  const geos = getSharedGeos();
  const siteList = Object.values(sites);

  function isClearForFlora(x, z) {
    if (Math.abs(x) < 96 && z > -215 && z < 215) return false;
    for (let i = 0; i < siteList.length; i++) {
      const s = siteList[i];
      if (Math.hypot(x - s.x, z - s.z) < 42) return false;
    }
    for (let i = 0; i < day.rings.length; i++) {
      const r = day.rings[i];
      if (Math.hypot(x - r.x, z - r.z) < 55) return false;
    }
    if (day.obstacles && day.obstacles.length) {
      if (minObstacleClearance(x, 12, z, day.obstacles) < 12) return false;
    }
    return true;
  }

  // ---- 1. Instanced Multi-Silhouette Trees, Rocks & Bushes ----
  const maxPines = quality.pines;
  const maxLeaves = quality.leaves;
  const maxRocks = quality.rocks;
  const maxBushes = quality.bushes;

  const pinePositions = [];
  const leafPositions = [];
  const rockPositions = [];
  const bushPositions = [];

  for (let attempt = 0; attempt < 2600 && (pinePositions.length < maxPines || leafPositions.length < maxLeaves); attempt++) {
    const x = (rng() * 2 - 1) * 1450;
    const z = 480 - rng() * 3100;
    if (!isClearForFlora(x, z)) continue;
    const h = heightAt(x, z);
    if (h < 4.5 || h > 96) continue;

    const sx = heightAt(x + 8, z) - h;
    const sz = heightAt(x, z + 8) - h;
    const slope = Math.hypot(sx, sz) / 8;
    if (slope > 0.65) {
      if (rockPositions.length < Math.min(180, maxRocks) && rng() < 0.35) {
        rockPositions.push({ x, y: h, z, s: 1.4 + rng() * 2.8, ry: rng() * Math.PI * 2 });
      }
      continue;
    }

    const scale = 0.72 + rng() * 0.82;
    const ry = rng() * Math.PI * 2;
    if (h > 34 || rng() < 0.62) {
      if (pinePositions.length < maxPines) pinePositions.push({ x, y: h, z, s: scale, ry });
    } else if (leafPositions.length < maxLeaves) {
      leafPositions.push({ x, y: h, z, s: scale * 0.92, ry });
    }
  }

  for (let attempt = 0; attempt < 900 && (rockPositions.length < maxRocks || bushPositions.length < maxBushes); attempt++) {
    const x = (rng() * 2 - 1) * 1050;
    const z = 360 - rng() * 2650;
    if (Math.abs(x) < 36 && z > -215 && z < 215) continue;
    const h = heightAt(x, z);
    if (h > 0.8 && h < 7.5 && rockPositions.length < maxRocks && rng() < 0.5) {
      rockPositions.push({ x, y: h - 0.3, z, s: 1.0 + rng() * 2.4, ry: rng() * Math.PI * 2 });
    } else if (h > 3.5 && h < 42 && isClearForFlora(x, z) && bushPositions.length < maxBushes) {
      bushPositions.push({ x, y: h, z, s: 0.8 + rng() * 1.1, ry: rng() * Math.PI * 2 });
    }
  }

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const upAxis = new THREE.Vector3(0, 1, 0);
  const posV = new THREE.Vector3();
  const scV = new THREE.Vector3();
  const colV = new THREE.Color();

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3e2b, roughness: 0.92, flatShading: true });
  const pineCanopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, flatShading: true });
  const leafCanopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, flatShading: true });

  if (pinePositions.length > 0) {
    const pineCanopies = new THREE.InstancedMesh(geos.pineCanopyGeo, pineCanopyMat, pinePositions.length);
    const pineTrunks = new THREE.InstancedMesh(geos.pineTrunkGeo, trunkMat, pinePositions.length);
    pineCanopies.castShadow = quality.shadows;
    pineCanopies.receiveShadow = quality.shadows;

    const palettePines = [theme.pineA, theme.pineB, theme.pineC];
    for (let i = 0; i < pinePositions.length; i++) {
      const p = pinePositions[i];
      posV.set(p.x, p.y - 0.4, p.z);
      q.setFromAxisAngle(upAxis, p.ry);
      scV.set(p.s, p.s * (0.9 + rng() * 0.28), p.s);
      m4.compose(posV, q, scV);
      pineCanopies.setMatrixAt(i, m4);
      pineTrunks.setMatrixAt(i, m4);
      colV.setHex(palettePines[i % 3]).multiplyScalar(0.92 + rng() * 0.16);
      pineCanopies.setColorAt(i, colV);
    }
    pineCanopies.instanceMatrix.needsUpdate = true;
    pineCanopies.instanceColor.needsUpdate = true;
    pineTrunks.instanceMatrix.needsUpdate = true;
    freezeStatic(pineCanopies);
    freezeStatic(pineTrunks);
    group.add(pineCanopies, pineTrunks);
  }

  if (leafPositions.length > 0) {
    const leafCanopies = new THREE.InstancedMesh(geos.leafCanopyGeo, leafCanopyMat, leafPositions.length);
    const leafTrunks = new THREE.InstancedMesh(geos.leafTrunkGeo, trunkMat, leafPositions.length);
    leafCanopies.castShadow = quality.shadows;
    leafCanopies.receiveShadow = quality.shadows;

    const paletteLeaves = [theme.leafA, theme.leafB, theme.leafC];
    for (let i = 0; i < leafPositions.length; i++) {
      const p = leafPositions[i];
      posV.set(p.x, p.y - 0.4, p.z);
      q.setFromAxisAngle(upAxis, p.ry);
      scV.set(p.s, p.s * (0.88 + rng() * 0.25), p.s);
      m4.compose(posV, q, scV);
      leafCanopies.setMatrixAt(i, m4);
      leafTrunks.setMatrixAt(i, m4);
      colV.setHex(paletteLeaves[i % 3]).multiplyScalar(0.92 + rng() * 0.16);
      leafCanopies.setColorAt(i, colV);
    }
    leafCanopies.instanceMatrix.needsUpdate = true;
    leafCanopies.instanceColor.needsUpdate = true;
    leafTrunks.instanceMatrix.needsUpdate = true;
    freezeStatic(leafCanopies);
    freezeStatic(leafTrunks);
    group.add(leafCanopies, leafTrunks);
  }

  if (rockPositions.length > 0) {
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
    const rocks = new THREE.InstancedMesh(geos.rockGeo, rockMat, rockPositions.length);
    rocks.receiveShadow = quality.shadows;
    for (let i = 0; i < rockPositions.length; i++) {
      const r = rockPositions[i];
      posV.set(r.x, r.y + r.s * 0.4, r.z);
      q.setFromAxisAngle(upAxis, r.ry);
      scV.set(r.s * 1.25, r.s * 0.72, r.s);
      m4.compose(posV, q, scV);
      rocks.setMatrixAt(i, m4);
      colV.setHex(i % 2 === 0 ? theme.rock : theme.rockDark).multiplyScalar(0.92 + rng() * 0.16);
      rocks.setColorAt(i, colV);
    }
    rocks.instanceMatrix.needsUpdate = true;
    rocks.instanceColor.needsUpdate = true;
    freezeStatic(rocks);
    group.add(rocks);
  }

  if (bushPositions.length > 0) {
    const bushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, flatShading: true });
    const bushes = new THREE.InstancedMesh(geos.bushGeo, bushMat, bushPositions.length);
    for (let i = 0; i < bushPositions.length; i++) {
      const b = bushPositions[i];
      posV.set(b.x, b.y + b.s * 0.8, b.z);
      q.setFromAxisAngle(upAxis, b.ry);
      scV.set(b.s * 1.2, b.s * 0.75, b.s);
      m4.compose(posV, q, scV);
      bushes.setMatrixAt(i, m4);
      colV.setHex(i % 2 === 0 ? theme.leafA : theme.pineB);
      bushes.setColorAt(i, colV);
    }
    bushes.instanceMatrix.needsUpdate = true;
    bushes.instanceColor.needsUpdate = true;
    freezeStatic(bushes);
    group.add(bushes);
  }

  // ---- 2. Instanced Bobbing Coastal Sailboats (2 draw calls instead of 84!) ----
  const boats = buildSailboats(day, heightAt, rng, geos, quality);
  group.add(boats.group);
  animators.push(boats.update);

  // ---- 3. Merged Handcrafted Landmark Set-Pieces (shared vertex-colored material!) ----
  const landmarkMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.76, flatShading: true,
  });

  const lh = buildLighthouse(sites.lighthouse, heightAt, theme, landmarkMat, geos, quality);
  group.add(lh.group);
  if (lh.update) animators.push(lh.update);

  const village = buildVillage(sites.village, heightAt, theme, rng, landmarkMat, quality);
  group.add(village);

  const windmill = buildWindmill(sites.windmill, heightAt, landmarkMat, geos, quality);
  group.add(windmill.group);
  animators.push(windmill.update);

  const pier = buildPierAndBoathouse(sites.pier, heightAt, landmarkMat, quality);
  group.add(pier);

  const keep = buildCoastalKeep(sites.keep, heightAt, landmarkMat, quality);
  group.add(keep);

  freezeStatic(group);

  return {
    group,
    update(t) {
      for (let i = 0; i < animators.length; i++) animators[i](t);
    },
  };
}

function buildSailboats(day, heightAt, rng, geos, quality) {
  const group = new THREE.Group();
  const maxBoats = quality.boats;
  const items = [];

  for (let tries = 0; tries < 240 && items.length < maxBoats; tries++) {
    const x = (rng() * 2 - 1) * 520;
    const z = -260 - rng() * 1900;
    const h = heightAt(x, z);
    if (h > -3.2) continue;
    if (day.obstacles && minObstacleClearance(x, 4, z, day.obstacles) < 28) continue;
    if (items.some((b) => Math.hypot(b.x - x, b.z - z) < 90)) continue;

    items.push({
      x, z,
      yaw: rng() * Math.PI * 2,
      scale: 0.78 + rng() * 0.45,
      phase: rng() * Math.PI * 2,
      coral: items.length % 3 === 0,
    });
  }

  if (items.length === 0) return { group, update() {} };

  const bodyMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.65, flatShading: true,
  });
  const sailMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.65, side: THREE.DoubleSide, flatShading: true,
  });

  const bodies = new THREE.InstancedMesh(geos.boatBodyGeo, bodyMat, items.length);
  const sails = new THREE.InstancedMesh(geos.boatSailGeo, sailMat, items.length);
  bodies.frustumCulled = false;
  sails.frustumCulled = false;

  const col = new THREE.Color();
  for (let i = 0; i < items.length; i++) {
    col.setHex(items[i].coral ? 0xff5a36 : 0xfff8ec);
    sails.setColorAt(i, col);
  }
  sails.instanceColor.needsUpdate = true;
  freezeStatic(bodies);
  freezeStatic(sails);
  group.add(bodies, sails);
  freezeStatic(group);

  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const quat = new THREE.Quaternion();
  const sc = new THREE.Vector3();

  function update(t) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      pos.set(it.x, Math.sin(t * 1.5 + it.phase) * 0.28, it.z);
      euler.set(
        Math.cos(t * 1.4 + it.phase) * 0.04,
        it.yaw,
        Math.sin(t * 1.2 + it.phase) * 0.06,
        'YXZ'
      );
      quat.setFromEuler(euler);
      sc.setScalar(it.scale);
      m4.compose(pos, quat, sc);
      bodies.setMatrixAt(i, m4);
      sails.setMatrixAt(i, m4);
    }
    bodies.instanceMatrix.needsUpdate = true;
    sails.instanceMatrix.needsUpdate = true;
  }
  update(0);

  return { group, update };
}

function buildLighthouse(site, heightAt, theme, landmarkMat, geos, quality) {
  const group = new THREE.Group();
  const baseY = Math.max(8, heightAt(site.x, site.z)) - 1.0;
  group.position.set(site.x, baseY, site.z);

  const C_CREAM = 0xf7f2e8;
  const C_CORAL = 0xef4e2d;
  const C_INK = 0x1a2c38;
  const C_STONE = 0x899298;

  const parts = [
    { geo: new THREE.CylinderGeometry(11, 13.5, 5.5, 8), color: C_STONE, pos: [0, 2.2, 0] },
    { geo: new THREE.CylinderGeometry(6.4, 7.4, 7.5, 8), color: C_CREAM, pos: [0, 8.5, 0] },
    { geo: new THREE.CylinderGeometry(5.5, 6.4, 7.5, 8), color: C_CORAL, pos: [0, 16.0, 0] },
    { geo: new THREE.CylinderGeometry(4.7, 5.5, 7.5, 8), color: C_CREAM, pos: [0, 23.5, 0] },
    { geo: new THREE.CylinderGeometry(4.1, 4.7, 7.5, 8), color: C_CORAL, pos: [0, 31.0, 0] },
    { geo: new THREE.CylinderGeometry(3.7, 4.1, 5.5, 8), color: C_CREAM, pos: [0, 37.5, 0] },
    { geo: new THREE.CylinderGeometry(5.6, 5.2, 1.4, 8), color: C_INK, pos: [0, 40.8, 0] },
    { geo: new THREE.ConeGeometry(4.4, 4.4, 8), color: C_CORAL, pos: [0, 48.2, 0] },
    { geo: new THREE.BoxGeometry(14, 7.5, 10), color: C_CREAM, pos: [-13, 6.2, 5] },
    { geo: new THREE.ConeGeometry(10.5, 5.5, 4), color: C_CORAL, pos: [-13, 12.6, 5], rot: [0, Math.PI / 4, 0] },
  ];

  const staticMesh = new THREE.Mesh(mergeColoredParts(parts), landmarkMat);
  staticMesh.castShadow = quality.shadows;
  staticMesh.receiveShadow = quality.shadows;
  freezeStatic(staticMesh);
  group.add(staticMesh);

  const lamp = new THREE.Mesh(
    new THREE.CylinderGeometry(3.4, 3.4, 4.6, 8),
    new THREE.MeshBasicMaterial({ color: 0xfff0a8 })
  );
  lamp.position.set(0, 43.8, 0);
  freezeStatic(lamp);
  group.add(lamp);

  let updateFn = null;
  if (quality.lighthouseBeam) {
    const beamMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xffe999) },
        uOpacity: { value: 0.06 + theme.nightFactor * 0.26 },
      },
      vertexShader: `
        varying float vLen;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vLen = clamp((abs(position.x) - 1.0) / 92.0, 0.0, 1.0);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vLen;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float fade = pow(1.0 - vLen, 2.2) * smoothstep(0.0, 0.08, vLen);
          float edge = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.4);
          float a = fade * edge * uOpacity;
          if (a < 0.002) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.Mesh(geos.beamGeo, beamMat);
    beam.position.set(0, 43.8, 0);
    group.add(beam);
    updateFn = (t) => { beam.rotation.y = t * 0.55; };
  }

  freezeStatic(group);
  return { group, update: updateFn };
}

function buildVillage(site, heightAt, theme, rng, landmarkMat, quality) {
  const group = new THREE.Group();
  const wallCols = [0xf7f1e3, 0xf2dfc4, 0xe8ece8, 0xf5e3d3];
  const roofCols = [0xd95738, 0x246b78, 0xc76b3b, 0x35546b];

  const solidParts = [];
  const winParts = [];
  const houseCount = 9;
  const mHouse = new THREE.Matrix4();
  const mLocal = new THREE.Matrix4();
  const qHouse = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const posH = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < houseCount; i++) {
    const ang = (i / houseCount) * Math.PI * 2 + rng() * 0.4;
    const dist = i === 0 ? 0 : 18 + rng() * 44;
    const hx = site.x + Math.cos(ang) * dist;
    const hz = site.z + Math.sin(ang) * dist;
    const hy = heightAt(hx, hz);
    if (hy < 5) continue;

    const w = 9 + rng() * 6;
    const h = 6.5 + rng() * 5.5;
    const d = 8 + rng() * 5;
    const yaw = rng() * Math.PI;
    posH.set(hx, hy - 1.2, hz);
    qHouse.setFromAxisAngle(up, yaw);
    mHouse.compose(posH, qHouse, one);

    solidParts.push({
      geo: new THREE.BoxGeometry(w, h, d),
      color: wallCols[i % wallCols.length],
      matrix: mHouse.clone().multiply(mLocal.makeTranslation(0, h / 2, 0)),
    });
    solidParts.push({
      geo: new THREE.ConeGeometry(Math.max(w, d) * 0.78, 5.2, 4),
      color: roofCols[i % roofCols.length],
      matrix: mHouse.clone()
        .multiply(mLocal.makeTranslation(0, h + 2.55, 0))
        .multiply(new THREE.Matrix4().makeRotationY(Math.PI / 4)),
    });

    if (theme.nightFactor > 0.3) {
      const mWA = mHouse.clone().multiply(mLocal.makeTranslation(0, h * 0.58, 0));
      const mWB = mHouse.clone().multiply(mLocal.makeTranslation(0, h * 0.58, 0));
      const gA = new THREE.BoxGeometry(w * 0.55, 2.0, d + 0.3); gA.applyMatrix4(mWA);
      const gB = new THREE.BoxGeometry(w + 0.3, 2.0, d * 0.52); gB.applyMatrix4(mWB);
      winParts.push(gA, gB);
    } else {
      solidParts.push({
        geo: new THREE.BoxGeometry(w * 0.55, 2.0, d + 0.3),
        color: 0x263f4f,
        matrix: mHouse.clone().multiply(mLocal.makeTranslation(0, h * 0.58, 0)),
      });
      solidParts.push({
        geo: new THREE.BoxGeometry(w + 0.3, 2.0, d * 0.52),
        color: 0x263f4f,
        matrix: mHouse.clone().multiply(mLocal.makeTranslation(0, h * 0.58, 0)),
      });
    }
  }

  if (solidParts.length > 0) {
    const mesh = new THREE.Mesh(mergeColoredParts(solidParts), landmarkMat);
    mesh.castShadow = quality.shadows;
    mesh.receiveShadow = quality.shadows;
    freezeStatic(mesh);
    group.add(mesh);
  }

  if (winParts.length > 0) {
    const winMesh = new THREE.Mesh(
      mergeSimpleGeos(winParts),
      new THREE.MeshBasicMaterial({ color: 0xffdf85 })
    );
    freezeStatic(winMesh);
    group.add(winMesh);
  }

  freezeStatic(group);
  return group;
}

function buildWindmill(site, heightAt, landmarkMat, geos, quality) {
  const group = new THREE.Group();
  const baseY = Math.max(12, heightAt(site.x, site.z)) - 1.2;
  group.position.set(site.x, baseY, site.z);
  group.rotation.y = site.x > 0 ? -Math.PI * 0.65 : Math.PI * 0.65;

  const towerMesh = new THREE.Mesh(mergeColoredParts([
    { geo: new THREE.CylinderGeometry(5.2, 8.8, 28, 7), color: 0xf4eee0, pos: [0, 14, 0] },
    { geo: new THREE.ConeGeometry(6.8, 7.5, 7), color: 0x284e5e, pos: [0, 31.6, 0] },
  ]), landmarkMat);
  towerMesh.castShadow = quality.shadows;
  towerMesh.receiveShadow = quality.shadows;
  freezeStatic(towerMesh);
  group.add(towerMesh);

  const hub = new THREE.Mesh(geos.windmillHubGeo, landmarkMat);
  hub.position.set(0, 25.5, 6.2);
  group.add(hub);

  freezeStatic(group);

  return {
    group,
    update(t) {
      hub.rotation.z = -t * 0.65;
    },
  };
}

function buildPierAndBoathouse(site, heightAt, landmarkMat, quality) {
  const baseY = Math.max(2.0, heightAt(site.x, site.z));
  const towardBay = site.x < 0 ? 1 : -1;

  const parts = [
    { geo: new THREE.BoxGeometry(16, 8.5, 12), color: 0xf4efe4, pos: [0, baseY + 3.5, 0] },
    { geo: new THREE.ConeGeometry(11.5, 5.2, 4), color: 0xe35536, pos: [0, baseY + 10.2, 0], rot: [0, Math.PI / 4, 0] },
    { geo: new THREE.BoxGeometry(46, 1.0, 9.5), color: 0xa67749, pos: [towardBay * 28, 2.4, 0] },
  ];
  for (let i = 0; i < 6; i++) {
    for (const sz of [-3.8, 3.8]) {
      parts.push({
        geo: new THREE.CylinderGeometry(0.5, 0.55, 7, 5),
        color: 0xa67749,
        pos: [towardBay * (10 + i * 8), 0.5, sz],
      });
    }
  }

  const mesh = new THREE.Mesh(mergeColoredParts(parts), landmarkMat);
  mesh.position.set(site.x, 0, site.z);
  mesh.castShadow = quality.shadows;
  mesh.receiveShadow = quality.shadows;
  freezeStatic(mesh);
  return mesh;
}

function buildCoastalKeep(site, heightAt, landmarkMat, quality) {
  const baseY = Math.max(16, heightAt(site.x, site.z)) - 1.5;
  const parts = [
    { geo: new THREE.BoxGeometry(20, 22, 20), color: 0xd8d3c8, pos: [0, 11, 0] },
    { geo: new THREE.CylinderGeometry(5.5, 6.2, 32, 7), color: 0xd8d3c8, pos: [9, 16, 8] },
    { geo: new THREE.ConeGeometry(7.2, 11, 7), color: 0x29596b, pos: [9, 37.5, 8] },
    { geo: new THREE.BoxGeometry(6, 3.2, 0.35), color: 0xff5a36, pos: [12.2, 43.2, 8] },
  ];
  const mesh = new THREE.Mesh(mergeColoredParts(parts), landmarkMat);
  mesh.position.set(site.x, baseY, site.z);
  mesh.castShadow = quality.shadows;
  mesh.receiveShadow = quality.shadows;
  freezeStatic(mesh);
  return mesh;
}
