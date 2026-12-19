// Hangarle — low-poly world built from the day's seed. Nothing external, all primitives.
import * as THREE from '../vendor/three.module.min.js';
import { PALETTES, mulberry32 } from './physics.js';

export function buildWorld(day) {
  const pal = PALETTES[day.paletteIdx % PALETTES.length];
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(pal.fog, 550, 3200);

  // ---- sky dome ----
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      top: { value: new THREE.Color(pal.skyTop) },
      bottom: { value: new THREE.Color(pal.horizon) },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 top;
      uniform vec3 bottom;
      varying vec3 vPos;
      void main() {
        float h = clamp(normalize(vPos).y * 1.5 + 0.22, 0.0, 1.0);
        gl_FragColor = vec4(mix(bottom, top, h), 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 24, 12), skyMat);
  scene.add(sky);

  // ---- lights ----
  scene.add(new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, pal.hemiI));
  const sun = new THREE.DirectionalLight(pal.sun, pal.sunI);
  sun.position.set(pal.sunPos[0] * 1000, pal.sunPos[1] * 1000, pal.sunPos[2] * 1000);
  scene.add(sun);

  const rng = mulberry32((day.seed ^ 0x9e3779b9) >>> 0);
  const lambert = (color) => new THREE.MeshLambertMaterial({ color });

  // ---- ground ----
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), lambert(pal.ground));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // ---- low-poly hills around the course ----
  const hillGeo = new THREE.ConeGeometry(1, 1, 6, 1);
  const hillMat = lambert(pal.hill);
  for (let i = 0; i < 26; i++) {
    const hill = new THREE.Mesh(hillGeo, hillMat);
    const ang = rng() * Math.PI * 2;
    const dist = 1500 + rng() * 3200;
    const r = 260 + rng() * 520;
    const h = 150 + rng() * 380;
    hill.scale.set(r, h, r);
    hill.position.set(Math.cos(ang) * dist, h / 2, -1400 + Math.sin(ang) * dist);
    scene.add(hill);
  }

  // ---- trees (instanced) ----
  const TREE_COUNT = 380;
  const treeGeo = new THREE.ConeGeometry(7, 18, 5, 1);
  treeGeo.translate(0, 9, 0);
  const trees = new THREE.InstancedMesh(treeGeo, lambert(0x3f6d43), TREE_COUNT);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();
  for (let i = 0; i < TREE_COUNT; i++) {
    let x = (rng() * 2 - 1) * 1300;
    if (Math.abs(x) < 55) x = Math.sign(x || 1) * (55 + rng() * 120);
    const z = 250 - rng() * 3400;
    const s = 0.7 + rng() * 0.9;
    pos.set(x, 0, z);
    sc.set(s, s, s);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
    m4.compose(pos, q, sc);
    trees.setMatrixAt(i, m4);
  }
  trees.instanceMatrix.needsUpdate = true;
  scene.add(trees);

  // ---- runway + little airport at the start ----
  const asphalt = lambert(0x353c42);
  const runway = new THREE.Mesh(new THREE.PlaneGeometry(46, 820), asphalt);
  runway.rotation.x = -Math.PI / 2;
  runway.position.set(0, 0.06, -300);
  scene.add(runway);
  const white = new THREE.MeshBasicMaterial({ color: 0xf4efe6 });
  for (let i = 0; i < 12; i++) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 15), white);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(0, 0.1, 90 - i * 60);
    scene.add(dash);
  }
  for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 24), white);
    bar.rotation.x = -Math.PI / 2;
    bar.position.set(-18 + i * 12, 0.1, 95);
    scene.add(bar);
    const bar2 = bar.clone();
    bar2.position.z = -692;
    scene.add(bar2);
  }
  // terminal, hangar, control tower
  const terminal = new THREE.Mesh(new THREE.BoxGeometry(28, 9, 16), lambert(0xe4ddcd));
  terminal.position.set(105, 4.5, -170);
  scene.add(terminal);
  const termRoof = new THREE.Mesh(new THREE.BoxGeometry(30, 1.4, 18), lambert(0x5c6b70));
  termRoof.position.set(105, 9.6, -170);
  scene.add(termRoof);
  const hangar = new THREE.Mesh(new THREE.BoxGeometry(30, 10, 20), lambert(0xa7b8c4));
  hangar.position.set(-105, 5, -220);
  scene.add(hangar);
  const hangarRoof = new THREE.Mesh(new THREE.CylinderGeometry(10.2, 10.2, 30.5, 10, 1, false, 0, Math.PI), lambert(0x8698a6));
  hangarRoof.rotation.z = Math.PI / 2;
  hangarRoof.rotation.y = Math.PI / 2;
  hangarRoof.position.set(-105, 10, -220);
  scene.add(hangarRoof);
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.4, 24, 8), lambert(0xd8d2c4));
  tower.position.set(78, 12, -120);
  scene.add(tower);
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.2, 4.5, 8), lambert(0x30404c));
  cab.position.set(78, 26, -120);
  scene.add(cab);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.7, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff5a36 }));
  beacon.position.set(78, 28.8, -120);
  scene.add(beacon);

  // ---- clouds ----
  const cloudMat = lambert(pal.cloud);
  const cloudGeo = new THREE.IcosahedronGeometry(1, 1);
  for (let i = 0; i < 16; i++) {
    const g = new THREE.Group();
    const cx = (rng() * 2 - 1) * 1400;
    const cy = 300 + rng() * 380;
    const cz = 200 - rng() * 3000;
    const n = 3 + Math.floor(rng() * 3);
    for (let j = 0; j < n; j++) {
      const puff = new THREE.Mesh(cloudGeo, cloudMat);
      puff.position.set((rng() * 2 - 1) * 60, (rng() * 2 - 1) * 8, (rng() * 2 - 1) * 34);
      puff.scale.set(40 + rng() * 40, 12 + rng() * 8, 30 + rng() * 25);
      g.add(puff);
    }
    g.position.set(cx, cy, cz);
    scene.add(g);
  }

  // ---- rings ----
  const ringGeo = new THREE.TorusGeometry(16, 1.7, 8, 28);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xff5a36 });
  const ringDoneMat = new THREE.MeshBasicMaterial({ color: 0x9bd6c4, transparent: true, opacity: 0.35 });
  const rings = day.rings.map((r) => {
    const mesh = new THREE.Mesh(ringGeo, ringMat.clone());
    mesh.position.set(r.x, r.y, r.z);
    scene.add(mesh);
    return mesh;
  });

  // ---- plane ----
  const plane = buildPlane();
  scene.add(plane.group);
  // soft blob shadow on the ground
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(6, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);

  function update(state, t) {
    plane.group.position.set(state.x, state.y, state.z);
    plane.group.rotation.set(state.pitch, -state.heading, -state.bank, 'YXZ');
    if (state.crashed) {
      plane.group.rotation.z = 0.55;
      plane.group.position.y = Math.max(0.8, 3.2);
    }
    plane.prop.rotation.z += (6 + state.throttle * 55 + state.speed * 0.25) * (1 / 60) * 12;
    // rings: highlight the next one, dim the passed ones
    for (let i = 0; i < rings.length; i++) {
      const mesh = rings[i];
      const r = day.rings[i];
      if (i < state.ringIdx) {
        mesh.material.color.setHex(0x9bd6c4);
        mesh.material.opacity = 0.35;
        mesh.material.transparent = true;
        mesh.scale.setScalar(1);
      } else if (i === state.ringIdx) {
        mesh.material.color.setHex(0xff5a36);
        mesh.material.opacity = 1;
        mesh.material.transparent = false;
        const s = 1 + Math.sin(t * 4) * 0.045;
        mesh.scale.setScalar(s);
        mesh.rotation.z = t * 0.25;
      } else {
        mesh.material.color.setHex(0xff8a5c);
        mesh.material.opacity = 0.85;
        mesh.material.transparent = true;
        mesh.scale.setScalar(1);
        mesh.rotation.z = 0;
      }
      void r;
    }
    // blob shadow follows the plane
    shadow.position.set(state.x, 0.35, state.z);
    const alt = Math.max(0, state.y);
    const k = Math.max(0.35, 1 - alt / 500);
    shadow.scale.setScalar(k * 1.4);
    shadow.material.opacity = 0.24 * Math.max(0, 1 - alt / 700);
    shadow.visible = !state.crashed;
  }

  return { scene, plane, rings, shadow, sky, pal, update };
}

function buildPlane() {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color: 0xf2c230 });
  const trimMat = new THREE.MeshLambertMaterial({ color: 0xf4efe6 });
  const accentMat = new THREE.MeshLambertMaterial({ color: 0x10222a });
  const glassMat = new THREE.MeshLambertMaterial({ color: 0x2b4152 });
  const tyreMat = new THREE.MeshLambertMaterial({ color: 0x1d2226 });

  const add = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };

  // fuselage (axis along Z, nose toward -Z)
  const fus = new THREE.CylinderGeometry(0.85, 0.55, 8, 7);
  fus.rotateX(Math.PI / 2);
  add(fus, bodyMat, 0, 0, 0);
  const nose = new THREE.ConeGeometry(0.85, 1.8, 7);
  nose.rotateX(-Math.PI / 2);
  add(nose, bodyMat, 0, 0, -4.9);
  const spinner = new THREE.ConeGeometry(0.32, 0.75, 6);
  spinner.rotateX(-Math.PI / 2);
  add(spinner, accentMat, 0, 0, -5.95);

  // canopy
  const canopy = new THREE.SphereGeometry(0.62, 8, 6);
  canopy.scale(1, 0.85, 2.2);
  add(canopy, glassMat, 0, 0.72, -1.1);

  // wings + trim tips
  add(new THREE.BoxGeometry(11.5, 0.22, 1.9), bodyMat, 0, 0.42, -0.5);
  add(new THREE.BoxGeometry(0.9, 0.3, 2.0), trimMat, 5.4, 0.42, -0.5);
  add(new THREE.BoxGeometry(0.9, 0.3, 2.0), trimMat, -5.4, 0.42, -0.5);

  // tail
  add(new THREE.BoxGeometry(4.4, 0.18, 1.2), bodyMat, 0, 0.48, 3.4);
  add(new THREE.BoxGeometry(0.2, 1.9, 1.3), trimMat, 0, 1.35, 3.5);

  // landing gear
  const wheel = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 10);
  wheel.rotateZ(Math.PI / 2);
  add(wheel, tyreMat, 1.35, -0.95, -0.5);
  add(wheel.clone(), tyreMat, -1.35, -0.95, -0.5);
  const noseWheel = new THREE.CylinderGeometry(0.3, 0.3, 0.24, 8);
  noseWheel.rotateZ(Math.PI / 2);
  add(noseWheel, tyreMat, 0, -0.8, -3.3);

  // propeller
  const prop = new THREE.Group();
  const bladeLen = 4.6;
  const blade = new THREE.BoxGeometry(0.24, bladeLen, 0.08);
  const b1 = new THREE.Mesh(blade, accentMat);
  const b2 = new THREE.Mesh(blade, accentMat);
  b2.rotation.z = Math.PI / 2;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.5, 8), trimMat);
  hub.rotation.x = Math.PI / 2;
  prop.add(b1, b2, hub);
  prop.position.set(0, 0, -6.2);
  group.add(prop);

  return { group, prop };
}
