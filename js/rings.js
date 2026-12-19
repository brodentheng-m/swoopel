// Sculptural aerial gates with honest clear opening (r = RING_RADIUS = 18),
// subtle safe-route sky beads, and pass-celebration confetti burst.
import * as THREE from '../vendor/three.module.min.js';
import { RING_RADIUS } from './physics.js';
import { mergeSimpleGeos, getQualityPreset } from './geo.js';

const RING_GEO_CACHE = {};

function getRingGeos(quality) {
  const key = quality.id;
  if (RING_GEO_CACHE[key]) return RING_GEO_CACHE[key];

  const outerGeo = new THREE.TorusGeometry(RING_RADIUS + 1.0, 1.65, quality.ringRadial, quality.ringTubular);
  const innerGeo = new THREE.TorusGeometry(RING_RADIUS - 0.55, 0.48, Math.max(5, quality.ringRadial - 2), quality.ringTubular);
  const haloGeo = new THREE.RingGeometry(RING_RADIUS - 0.5, RING_RADIUS + 4.4, quality.ringTubular);

  // Merge all 4 directional chevron tabs into 1 BufferGeometry (saves 18 draw calls across 6 gates)
  const tabItems = [];
  for (let k = 0; k < 4; k++) {
    const a = k * (Math.PI / 2);
    tabItems.push({
      geo: new THREE.BoxGeometry(2.6, 4.4, 2.2),
      pos: [Math.cos(a) * (RING_RADIUS + 2.6), Math.sin(a) * (RING_RADIUS + 2.6), 0],
      rot: [0, 0, a + Math.PI / 2],
    });
  }
  const tabsGeo = mergeSimpleGeos(tabItems);
  const beadGeo = new THREE.OctahedronGeometry(0.58, 0);
  const burstGeo = new THREE.OctahedronGeometry(1.2, 0);

  const bundle = { outerGeo, innerGeo, haloGeo, tabsGeo, beadGeo, burstGeo };
  for (const g of Object.values(bundle)) g.userData.shared = true;
  RING_GEO_CACHE[key] = bundle;
  return bundle;
}

export function buildRings(day, theme, quality = getQualityPreset('high')) {
  const group = new THREE.Group();
  const geos = getRingGeos(quality);

  const gates = day.rings.map((r, idx) => {
    const root = new THREE.Group();
    root.position.set(r.x, r.y, r.z);

    const outerMat = new THREE.MeshStandardMaterial({
      color: theme.ringAccent,
      emissive: theme.ringAccent,
      emissiveIntensity: 0.25 + theme.nightFactor * 0.45,
      roughness: 0.38,
      metalness: 0.06,
      flatShading: true,
      transparent: true,
      opacity: 1,
    });
    const innerMat = new THREE.MeshStandardMaterial({
      color: theme.ringInner,
      emissive: theme.ringInner,
      emissiveIntensity: 0.18 + theme.nightFactor * 0.25,
      roughness: 0.42,
      flatShading: true,
      transparent: true,
      opacity: 1,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: theme.ringAccent,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const outer = new THREE.Mesh(geos.outerGeo, outerMat);
    const inner = new THREE.Mesh(geos.innerGeo, innerMat);
    const halo = new THREE.Mesh(geos.haloGeo, haloMat);
    const tabGroup = new THREE.Mesh(geos.tabsGeo, innerMat);

    root.add(outer, inner, halo, tabGroup);
    group.add(root);

    return { root, outer, inner, halo, tabGroup, outerMat, innerMat, haloMat, idx, passAnim: 0 };
  });

  // ---- Subtle floating course-path guide beads following the safe route ----
  const pathPts = [new THREE.Vector3(day.start.x, day.start.y - 6, day.start.z - 65)];
  const legEnds = [0]; // index in pathPts where each ring sits
  for (let i = 0; i < day.rings.length; i++) {
    if (i > 0 && day.safeWaypoints && day.safeWaypoints[i - 1]) {
      const wp = day.safeWaypoints[i - 1];
      pathPts.push(new THREE.Vector3(wp.x, wp.y, wp.z));
    }
    const r = day.rings[i];
    pathPts.push(new THREE.Vector3(r.x, r.y, r.z));
    legEnds.push(pathPts.length - 1);
  }
  const curve = new THREE.CatmullRomCurve3(pathPts);
  const beadCount = quality.beads;
  const beadMat = new THREE.MeshBasicMaterial({
    color: 0xffe8c8,
    transparent: true,
    opacity: 0.62,
  });
  const beads = new THREE.InstancedMesh(geos.beadGeo, beadMat, beadCount);
  const beadMeta = [];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  const totalCurveSpans = pathPts.length - 1;

  for (let i = 0; i < beadCount; i++) {
    const u = (i + 0.5) / beadCount;
    const p = curve.getPoint(u);
    const nearRing = day.rings.some((r) => Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z) < 28);
    // Map curve parameter u to ring segment index
    const ptIdx = u * totalCurveSpans;
    let segIdx = day.rings.length - 1;
    for (let rIdx = 0; rIdx < day.rings.length; rIdx++) {
      if (ptIdx <= legEnds[rIdx + 1]) { segIdx = rIdx; break; }
    }
    beadMeta.push({ p, nearRing, segIdx });
    sc.setScalar(nearRing ? 0.001 : 1);
    m4.compose(p, q, sc);
    beads.setMatrixAt(i, m4);
  }
  beads.instanceMatrix.needsUpdate = true;
  group.add(beads);

  // ---- Pass-celebration low-poly sparkle burst ----
  const BURST_N = quality.burstCount;
  const burstMat = new THREE.MeshBasicMaterial({ color: 0x5be3c2, transparent: true, opacity: 0 });
  const burstMesh = new THREE.InstancedMesh(geos.burstGeo, burstMat, BURST_N);
  burstMesh.visible = false;
  group.add(burstMesh);

  const burstOrigin = new THREE.Vector3();
  let burstAge = 99;
  const burstDirs = Array.from({ length: BURST_N }, (_, i) => {
    const a = (i / BURST_N) * Math.PI * 2;
    const spread = (i % 3 - 1) * 0.35;
    return new THREE.Vector3(Math.cos(a), Math.sin(a), spread).normalize();
  });

  let prevRingIdx = 0;

  function triggerBurst(ringIdx) {
    const r = day.rings[ringIdx];
    if (!r) return;
    burstOrigin.set(r.x, r.y, r.z);
    burstAge = 0;
    burstMesh.visible = true;
  }

  function update(state, t, dt, isMenu = false) {
    if (!isMenu && state.ringIdx > prevRingIdx) {
      triggerBurst(state.ringIdx - 1);
      if (gates[state.ringIdx - 1]) gates[state.ringIdx - 1].passAnim = 1.0;
    }
    prevRingIdx = state.ringIdx;

    for (let i = 0; i < gates.length; i++) {
      const g = gates[i];
      if (g.passAnim > 0) g.passAnim = Math.max(0, g.passAnim - dt * 2.2);

      if (i < state.ringIdx) {
        g.outerMat.color.setHex(0x4dd4b0);
        g.outerMat.emissive.setHex(0x2fa88b);
        g.outerMat.emissiveIntensity = 0.25 + g.passAnim * 0.7;
        g.outerMat.opacity = 0.38;
        g.innerMat.opacity = 0.32;
        g.halo.visible = false;
        g.root.scale.setScalar(1 + g.passAnim * 0.22);
        g.tabGroup.rotation.z = 0;
      } else if (i === state.ringIdx) {
        g.outerMat.color.setHex(theme.ringAccent);
        g.outerMat.emissive.setHex(theme.ringAccent);
        g.outerMat.emissiveIntensity = 0.32 + theme.nightFactor * 0.55 + Math.sin(t * 4.5) * 0.1;
        g.outerMat.opacity = 1.0;
        g.innerMat.opacity = 1.0;
        g.halo.visible = true;
        g.haloMat.opacity = 0.18 + Math.sin(t * 4.5) * 0.08 + theme.nightFactor * 0.1;
        g.root.scale.setScalar(1 + Math.sin(t * 3.8) * 0.032);
        g.tabGroup.rotation.z = t * 0.45;
      } else {
        g.outerMat.color.setHex(0xff7f56);
        g.outerMat.emissive.setHex(0xff5a36);
        g.outerMat.emissiveIntensity = 0.16 + theme.nightFactor * 0.35;
        g.outerMat.opacity = 0.86;
        g.innerMat.opacity = 0.82;
        g.halo.visible = false;
        g.root.scale.setScalar(1.0);
        g.tabGroup.rotation.z = 0;
      }
    }

    beads.visible = !isMenu;
    if (!isMenu) {
      for (let i = 0; i < beadCount; i++) {
        const bm = beadMeta[i];
        const distFromPlane = Math.hypot(bm.p.x - state.x, bm.p.y - state.y, bm.p.z - state.z);
        const active = !bm.nearRing && distFromPlane > 95 && bm.segIdx >= state.ringIdx && bm.segIdx <= state.ringIdx + 1;
        const pulse = active ? (0.8 + 0.25 * Math.sin(t * 4 - i * 0.6)) : 0.0001;
        sc.setScalar(pulse);
        m4.compose(bm.p, q, sc);
        beads.setMatrixAt(i, m4);
      }
      beads.instanceMatrix.needsUpdate = true;
    }

    if (burstAge < 0.85) {
      burstAge += dt;
      const k = burstAge / 0.85;
      burstMat.opacity = (1 - k) * 0.9;
      const dist = RING_RADIUS + k * 28;
      sc.setScalar((1 - k) * 1.45);
      for (let i = 0; i < BURST_N; i++) {
        const d = burstDirs[i];
        tmpPos.set(
          burstOrigin.x + d.x * dist,
          burstOrigin.y + d.y * dist,
          burstOrigin.z + d.z * dist
        );
        m4.compose(tmpPos, q, sc);
        burstMesh.setMatrixAt(i, m4);
      }
      burstMesh.instanceMatrix.needsUpdate = true;
    } else {
      burstMesh.visible = false;
    }
  }

  return { group, gates, update };
}
