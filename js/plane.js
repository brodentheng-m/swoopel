// Hero chunky low-poly bush plane (Skyhawk) — designer-toy proportions, flat-shaded facets.
// Merged & cached static geometry buckets cut plane draw calls from ~50 down to ~8.
import * as THREE from '../vendor/three.module.min.js';
import { mergeColoredParts, mergeSimpleGeos, getQualityPreset } from './geo.js';

function buildLoftedFuselage() {
  const stations = [
    { z: -4.70, w: 0.48, top:  0.34, bot: -0.34, ch: 0.36 },
    { z: -4.25, w: 0.78, top:  0.56, bot: -0.58, ch: 0.30 },
    { z: -2.45, w: 0.94, top:  0.66, bot: -0.68, ch: 0.26 },
    { z: -1.85, w: 1.02, top:  0.70, bot: -0.72, ch: 0.24 },
    { z:  0.65, w: 0.98, top:  0.70, bot: -0.68, ch: 0.24 },
    { z:  1.65, w: 0.72, top:  0.56, bot: -0.44, ch: 0.28 },
    { z:  3.45, w: 0.36, top:  0.36, bot: -0.14, ch: 0.30 },
    { z:  4.65, w: 0.14, top:  0.24, bot:  0.02, ch: 0.32 },
  ];

  function ring(s) {
    const cx = s.w * s.ch;
    const h = s.top - s.bot;
    const cy = h * s.ch * 0.55;
    return [
      [-s.w + cx, s.top,      s.z],
      [ s.w - cx, s.top,      s.z],
      [ s.w,      s.top - cy, s.z],
      [ s.w,      s.bot + cy, s.z],
      [ s.w - cx, s.bot,      s.z],
      [-s.w + cx, s.bot,      s.z],
      [-s.w,      s.bot + cy, s.z],
      [-s.w,      s.top - cy, s.z],
    ];
  }

  const rings = stations.map(ring);
  const pos = [];
  const pushTri = (a, b, c) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let j = 0; j < 8; j++) {
      const jn = (j + 1) % 8;
      pushTri(r0[j], r1[j], r1[jn]);
      pushTri(r0[j], r1[jn], r0[jn]);
    }
  }

  const frontC = [0, (stations[0].top + stations[0].bot) * 0.5, stations[0].z - 0.12];
  for (let j = 0; j < 8; j++) {
    const jn = (j + 1) % 8;
    pushTri(frontC, rings[0][j], rings[0][jn]);
  }

  const last = rings[rings.length - 1];
  const backC = [0, (stations[stations.length - 1].top + stations[stations.length - 1].bot) * 0.5, stations[stations.length - 1].z + 0.08];
  for (let j = 0; j < 8; j++) {
    const jn = (j + 1) % 8;
    pushTri(backC, last[jn], last[j]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildAirfoilWing(span, chordRoot, chordTip, thickness) {
  const shape = new THREE.Shape();
  shape.moveTo(-0.50, 0.00);
  shape.lineTo(-0.42,  0.46);
  shape.lineTo(-0.14,  0.56);
  shape.lineTo( 0.22,  0.34);
  shape.lineTo( 0.50,  0.02);
  shape.lineTo( 0.48, -0.06);
  shape.lineTo(-0.18, -0.20);
  shape.lineTo(-0.44, -0.18);
  shape.closePath();

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: span,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 1,
  });

  const posAttr = extrude.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const cx = posAttr.getX(i);
    const cy = posAttr.getY(i);
    const cz = posAttr.getZ(i);
    const t = Math.max(0, Math.min(1, cz / span));
    const chord = chordRoot + (chordTip - chordRoot) * t;
    const thick = thickness * (1 - t * 0.22);
    const sweepZ = t * 0.18;
    const dihedralY = t * 0.26;
    posAttr.setXYZ(i, cz, cy * thick + dihedralY, cx * chord + sweepZ);
  }
  const nonIndexed = extrude.toNonIndexed();
  extrude.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function buildTailFin() {
  const s = new THREE.Shape();
  s.moveTo(-1.15, 0.0);
  s.lineTo(-0.35, 1.95);
  s.lineTo( 0.55, 1.95);
  s.lineTo( 0.85, 0.0);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 1,
  });
  g.translate(0, 0, -0.08);
  g.rotateY(-Math.PI / 2);
  const ni = g.toNonIndexed();
  g.dispose();
  ni.computeVertexNormals();
  return ni;
}

function makeSoftShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(8, 22, 30, 0.55)');
  grad.addColorStop(0.55, 'rgba(8, 22, 30, 0.25)');
  grad.addColorStop(1, 'rgba(8, 22, 30, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  tex.userData.shared = true;
  return tex;
}

function makePropBlurTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 58);
  grad.addColorStop(0, 'rgba(20, 34, 42, 0.0)');
  grad.addColorStop(0.38, 'rgba(20, 34, 42, 0.14)');
  grad.addColorStop(0.84, 'rgba(20, 34, 42, 0.09)');
  grad.addColorStop(0.93, 'rgba(255, 212, 56, 0.24)');
  grad.addColorStop(1.0, 'rgba(255, 212, 56, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  tex.userData.shared = true;
  return tex;
}

// Cached plane assets so rebuilding world never re-extrudes airfoils or re-draws canvas textures
let PLANE_CACHE = null;

function getPlaneCache() {
  if (PLANE_CACHE) return PLANE_CACHE;

  const C_YELLOW = 0xffcc29;
  const C_YELLOW_DARK = 0xebb118;
  const C_CREAM = 0xf6f1e6;
  const C_CORAL = 0xff5a36;
  const C_INK = 0x182630;
  const C_SEAT = 0x26313a;
  const C_TIRE = 0x1a1e22;
  const C_METAL = 0xc5ced4;

  const paintParts = [];
  const darkParts = [];
  const glassParts = [];

  const pushPaint = (geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    paintParts.push({ geo, color, pos: [x, y, z], rot: [rx, ry, rz] });
  };
  const pushDark = (geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    darkParts.push({ geo, color, pos: [x, y, z], rot: [rx, ry, rz] });
  };

  // 1. Fuselage & stripes
  pushPaint(buildLoftedFuselage(), C_YELLOW);
  pushDark(new THREE.BoxGeometry(0.95, 0.14, 1.55), C_INK, 0, 0.62, -3.28, 0.06, 0, 0);
  for (const s of [-1, 1]) {
    pushPaint(new THREE.BoxGeometry(0.08, 0.22, 4.4), C_CREAM, s * 0.96, 0.04, -0.45, 0, s * -0.04, 0);
    pushPaint(new THREE.BoxGeometry(0.09, 0.09, 4.35), C_CORAL, s * 0.98, 0.17, -0.45, 0, s * -0.04, 0);
  }
  pushDark(new THREE.BoxGeometry(0.76, 0.30, 0.14), C_INK, 0, -0.14, -4.74);
  pushPaint(new THREE.BoxGeometry(0.68, 0.05, 0.18), C_METAL, 0, -0.14, -4.76);
  const exhaustGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.65, 6);
  exhaustGeo.rotateX(Math.PI / 2);
  pushDark(exhaustGeo, C_INK, -0.64, -0.48, -3.55, 0.15, -0.25, 0);
  pushDark(exhaustGeo.clone(), C_INK, 0.64, -0.48, -3.55, 0.15, 0.25, 0);

  // 2. Cabin interior, roof & pillars
  pushDark(new THREE.BoxGeometry(1.62, 0.12, 2.35), C_INK, 0, 0.64, -0.68);
  pushDark(new THREE.BoxGeometry(1.52, 0.34, 0.42), C_INK, 0, 0.85, -1.62);
  for (const sx of [-0.38, 0.38]) {
    pushDark(new THREE.BoxGeometry(0.56, 0.66, 0.20), C_SEAT, sx, 1.05, -0.22, -0.12, 0, 0);
    pushPaint(new THREE.BoxGeometry(0.42, 0.22, 0.16), C_CREAM, sx, 1.44, -0.16);
  }
  pushPaint(new THREE.IcosahedronGeometry(0.24, 1), C_CREAM, -0.38, 1.36, -0.58);
  pushDark(new THREE.BoxGeometry(0.32, 0.11, 0.16), C_INK, -0.38, 1.38, -0.74);

  pushPaint(new THREE.BoxGeometry(1.88, 0.26, 2.35), C_YELLOW, 0, 1.66, -0.42);
  pushPaint(new THREE.BoxGeometry(1.42, 0.78, 1.65), C_YELLOW, 0, 1.08, 1.08, -0.42, 0, 0);

  for (const sx of [-0.84, 0.84]) {
    pushPaint(new THREE.BoxGeometry(0.14, 1.18, 0.16), C_YELLOW_DARK, sx, 1.12, -1.78, -0.36, 0, sx * -0.06);
    pushPaint(new THREE.BoxGeometry(0.14, 1.02, 0.16), C_YELLOW_DARK, sx, 1.16, -0.62);
    pushPaint(new THREE.BoxGeometry(0.14, 1.02, 0.20), C_YELLOW_DARK, sx, 1.16, 0.56, 0.16, 0, 0);
  }
  glassParts.push({ geo: new THREE.BoxGeometry(1.60, 1.05, 0.06), pos: [0, 1.16, -1.78], rot: [-0.36, 0, 0] });
  for (const sx of [-0.88, 0.88]) {
    glassParts.push({ geo: new THREE.BoxGeometry(0.05, 0.84, 1.95), pos: [sx, 1.16, -0.58] });
  }

  // 3. High airfoil wings + struts
  const rightWingGeo = buildAirfoilWing(5.6, 2.15, 1.62, 0.42);
  const leftWingGeo = rightWingGeo.clone();
  leftWingGeo.scale(-1, 1, 1);
  const lPos = leftWingGeo.attributes.position;
  for (let i = 0; i < lPos.count; i += 3) {
    const x1 = lPos.getX(i + 1), y1 = lPos.getY(i + 1), z1 = lPos.getZ(i + 1);
    const x2 = lPos.getX(i + 2), y2 = lPos.getY(i + 2), z2 = lPos.getZ(i + 2);
    lPos.setXYZ(i + 1, x2, y2, z2);
    lPos.setXYZ(i + 2, x1, y1, z1);
  }
  leftWingGeo.computeVertexNormals();
  pushPaint(rightWingGeo, C_YELLOW,  0.75, 1.62, -0.62);
  pushPaint(leftWingGeo,  C_YELLOW, -0.75, 1.62, -0.62);

  for (const sx of [-1, 1]) {
    pushPaint(new THREE.BoxGeometry(0.54, 0.26, 1.56), C_CREAM, sx * 5.64, 1.85, -0.45, 0, 0, sx * 0.045);
    pushPaint(new THREE.BoxGeometry(0.64, 0.23, 1.48), C_CORAL, sx * 6.22, 1.88, -0.43, 0, 0, sx * 0.055);
    pushDark(new THREE.BoxGeometry(0.11, 2.85, 0.14), C_INK, sx * 2.15, 0.72, -0.62, 0, 0, sx * -0.92);
  }

  // 4. Tailplane & stabilizer
  pushPaint(buildTailFin(), C_YELLOW, 0, 0.36, 3.85);
  pushPaint(new THREE.BoxGeometry(0.24, 0.42, 0.96), C_CREAM, 0, 1.68, 3.92);
  pushPaint(new THREE.BoxGeometry(0.26, 0.28, 0.90), C_CORAL, 0, 2.02, 3.96);
  pushPaint(new THREE.BoxGeometry(4.4, 0.20, 1.25), C_YELLOW, 0, 0.46, 3.80);
  pushPaint(new THREE.BoxGeometry(0.45, 0.22, 1.22), C_CREAM,  2.12, 0.46, 3.82);
  pushPaint(new THREE.BoxGeometry(0.45, 0.22, 1.22), C_CREAM, -2.12, 0.46, 3.82);
  pushDark(new THREE.CylinderGeometry(0.025, 0.035, 0.85, 5), C_INK, 0, 2.12, 0.45, -0.25, 0, 0);

  // 5. Landing gear + wheel spats
  for (const sx of [-1, 1]) {
    const wheelGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.36, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.40, 8);
    hubGeo.rotateZ(Math.PI / 2);
    pushDark(new THREE.BoxGeometry(0.14, 1.32, 0.22), C_INK, sx * 1.12, -0.78, -0.92, 0, 0, sx * 0.56);
    pushPaint(new THREE.BoxGeometry(0.46, 0.42, 1.28), C_YELLOW, sx * 1.56, -1.10, -0.92);
    pushPaint(new THREE.BoxGeometry(0.48, 0.11, 1.24), C_CORAL, sx * 1.56, -1.08, -0.92);
    pushDark(wheelGeo, C_TIRE, sx * 1.56, -1.32, -0.92);
    pushPaint(hubGeo, C_CREAM, sx * 1.56, -1.32, -0.92);
  }
  const noseWheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.28, 8);
  noseWheelGeo.rotateZ(Math.PI / 2);
  pushDark(new THREE.BoxGeometry(0.12, 0.85, 0.16), C_INK, 0, -0.82, -3.42, -0.22, 0, 0);
  pushDark(noseWheelGeo, C_TIRE, 0, -1.22, -3.55);

  // 6. Propeller + spinner merged into 1 geometry
  const propParts = [];
  const spinnerGeo = new THREE.ConeGeometry(0.38, 0.92, 8);
  spinnerGeo.rotateX(-Math.PI / 2);
  propParts.push({ geo: spinnerGeo, color: C_CORAL, pos: [0, 0, -0.35] });
  for (let b = 0; b < 2; b++) {
    const rz = b * Math.PI;
    const mBlade = new THREE.Matrix4().makeRotationZ(rz)
      .multiply(new THREE.Matrix4().makeTranslation(0, 1.05, 0))
      .multiply(new THREE.Matrix4().makeRotationY(0.22));
    propParts.push({ geo: new THREE.BoxGeometry(0.28, 1.95, 0.07), color: C_INK, matrix: mBlade });
    const mTip = new THREE.Matrix4().makeRotationZ(rz)
      .multiply(new THREE.Matrix4().makeTranslation(0, 1.96, 0))
      .multiply(new THREE.Matrix4().makeRotationY(0.22));
    propParts.push({ geo: new THREE.BoxGeometry(0.29, 0.26, 0.08), color: C_YELLOW, matrix: mTip });
  }

  const paintGeo = mergeColoredParts(paintParts);
  const darkGeo = mergeColoredParts(darkParts);
  const glassGeo = mergeSimpleGeos(glassParts);
  const propGeo = mergeColoredParts(propParts);
  const propBlurGeo = new THREE.PlaneGeometry(4.3, 4.3);
  const shadowGeo = new THREE.PlaneGeometry(16, 14);
  const navGeo = new THREE.SphereGeometry(0.13, 6, 5);
  const tailNavGeo = new THREE.SphereGeometry(0.11, 6, 5);

  const sharedGeos = [paintGeo, darkGeo, glassGeo, propGeo, propBlurGeo, shadowGeo, navGeo, tailNavGeo];
  for (const g of sharedGeos) g.userData.shared = true;

  PLANE_CACHE = {
    paintGeo, darkGeo, glassGeo, propGeo, propBlurGeo, shadowGeo, navGeo, tailNavGeo,
    blurTex: makePropBlurTexture(),
    shadowTex: makeSoftShadowTexture(),
  };
  return PLANE_CACHE;
}

export function buildPlane(theme, quality = getQualityPreset('high')) {
  const cache = getPlaneCache();
  const group = new THREE.Group();
  const bodyRoot = new THREE.Group();
  group.add(bodyRoot);

  const paintMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.45, metalness: 0.04, flatShading: true,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.72, metalness: 0.06, flatShading: true,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x628ea8, roughness: 0.15, metalness: 0.15,
    transparent: true, opacity: 0.42, flatShading: true,
  });

  const paintMesh = new THREE.Mesh(cache.paintGeo, paintMat);
  paintMesh.castShadow = quality.shadows;
  paintMesh.receiveShadow = quality.shadows;
  bodyRoot.add(paintMesh);

  const darkMesh = new THREE.Mesh(cache.darkGeo, darkMat);
  darkMesh.castShadow = quality.shadows;
  darkMesh.receiveShadow = quality.shadows;
  bodyRoot.add(darkMesh);

  const glassMesh = new THREE.Mesh(cache.glassGeo, glassMat);
  bodyRoot.add(glassMesh);

  // Nav lights + tail strobe
  const navLights = [];
  for (const sx of [-1, 1]) {
    const navMat = new THREE.MeshBasicMaterial({ color: sx < 0 ? 0xff3b30 : 0x2de06d });
    const nav = new THREE.Mesh(cache.navGeo, navMat);
    nav.position.set(sx * 6.56, 1.90, -0.66);
    bodyRoot.add(nav);
    navLights.push({ mesh: nav });
  }
  const tailLight = new THREE.Mesh(cache.tailNavGeo, new THREE.MeshBasicMaterial({ color: 0xfff8e6 }));
  tailLight.position.set(0, 2.38, 4.18);
  bodyRoot.add(tailLight);

  // Spinning propeller + blur disc
  const prop = new THREE.Group();
  prop.position.set(0, 0.02, -4.85);
  bodyRoot.add(prop);

  const propMesh = new THREE.Mesh(cache.propGeo, paintMat);
  propMesh.castShadow = quality.shadows;
  prop.add(propMesh);

  const propBlurMat = new THREE.MeshBasicMaterial({
    map: cache.blurTex,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const propBlur = new THREE.Mesh(cache.propBlurGeo, propBlurMat);
  propBlur.position.set(0, 0, -0.04);
  prop.add(propBlur);

  // Ground contact blob shadow
  const shadow = new THREE.Mesh(
    cache.shadowGeo,
    new THREE.MeshBasicMaterial({
      map: cache.shadowTex,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;

  // Wingtip air-ribbon trails (disabled on LOW for extra savings)
  const TRAIL_LEN = quality.trails ? quality.trailLen : 0;
  const trails = TRAIL_LEN > 0 ? [-1, 1].map(() => {
    const positions = new Float32Array(TRAIL_LEN * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: theme.id === 'night' ? 0xaed2ff : 0xffffff,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    return { line, positions, initialized: false };
  }) : [];

  const tmpTipL = new THREE.Vector3();
  const tmpTipR = new THREE.Vector3();
  let lastBank = 0;

  function resetTrails(x, y, z) {
    for (const tr of trails) {
      for (let i = 0; i < TRAIL_LEN; i++) {
        tr.positions[i * 3] = x;
        tr.positions[i * 3 + 1] = y;
        tr.positions[i * 3 + 2] = z;
      }
      tr.line.geometry.attributes.position.needsUpdate = true;
      tr.initialized = false;
    }
  }

  function updateVisuals(state, t, isMenu, groundHeightFn) {
    const rpm = isMenu ? 0.58 : Math.max(0.22, state.throttle * 0.85 + state.speed * 0.008);
    prop.rotation.z += (14 + rpm * 44) * (1 / 60);
    propBlurMat.opacity = isMenu ? 0.26 : Math.min(0.42, 0.12 + rpm * 0.32);

    if (isMenu) {
      bodyRoot.position.y = Math.sin(t * 2.1) * 0.16;
      bodyRoot.rotation.z = Math.sin(t * 1.3) * 0.035;
    } else {
      bodyRoot.position.y = 0;
      const bankVel = state.bank - lastBank;
      lastBank = state.bank;
      bodyRoot.rotation.z = -bankVel * 0.35;
    }

    const blink = (Math.sin(t * 6.0) > 0.72) ? 1.4 : 0.75;
    const navSc = 0.85 + (blink - 0.75) * 0.55;
    for (let i = 0; i < navLights.length; i++) navLights[i].mesh.scale.setScalar(navSc);
    tailLight.scale.setScalar(Math.sin(t * 4.5) > 0.8 ? 1.5 : 0.75);

    const px = group.position.x;
    const py = group.position.y;
    const pz = group.position.z;
    const gh = groundHeightFn ? Math.max(0.08, groundHeightFn(px, pz) + 0.16) : 0.16;
    const agl = Math.max(0, py - gh);
    shadow.position.set(px, gh, pz);
    shadow.rotation.z = group.rotation.y;
    const k = Math.max(0.42, 1.25 - agl / 240);
    shadow.scale.set(k, k, 1);
    shadow.material.opacity = state.crashed ? 0 : 0.42 * Math.max(0, 1 - agl / 280);
    shadow.visible = !state.crashed && agl < 280;

    if (trails.length === 0) return;

    const showTrails = !isMenu && !state.crashed && state.speed > 32;
    if (showTrails) group.updateMatrixWorld();
    for (let s = 0; s < 2; s++) {
      const tr = trails[s];
      tr.line.visible = showTrails;
      if (!showTrails) {
        tr.initialized = false;
        continue;
      }
      const tip = s === 0 ? tmpTipL.set(-6.5, 1.9, -0.3) : tmpTipR.set(6.5, 1.9, -0.3);
      tip.applyMatrix4(group.matrixWorld);
      if (!tr.initialized) {
        for (let i = 0; i < TRAIL_LEN; i++) {
          tr.positions[i * 3] = tip.x;
          tr.positions[i * 3 + 1] = tip.y;
          tr.positions[i * 3 + 2] = tip.z;
        }
        tr.initialized = true;
      } else {
        for (let i = TRAIL_LEN - 1; i > 0; i--) {
          tr.positions[i * 3] = tr.positions[(i - 1) * 3];
          tr.positions[i * 3 + 1] = tr.positions[(i - 1) * 3 + 1];
          tr.positions[i * 3 + 2] = tr.positions[(i - 1) * 3 + 2];
        }
        tr.positions[0] = tip.x;
        tr.positions[1] = tip.y;
        tr.positions[2] = tip.z;
      }
      tr.line.geometry.attributes.position.needsUpdate = true;
      const bankBoost = Math.min(1, Math.abs(state.bank) * 1.4 + (state.speed - 38) / 55);
      tr.line.material.opacity = 0.14 + bankBoost * 0.28;
    }
  }

  return { group, prop, shadow, trails, updateVisuals, resetTrails };
}
