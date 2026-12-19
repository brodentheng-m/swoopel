// Shared geometry-merging utilities and graphics quality presets for Swoopel.
import * as THREE from '../vendor/three.module.min.js';

export const QUALITY_LEVELS = ['high', 'medium', 'low'];

export const QUALITY_PRESETS = {
  high: {
    id: 'high',
    label: 'HIGH',
    pixelRatioCap: 2,
    shadows: true,
    shadowMapSize: 1024,
    terrainNx: 120,
    terrainNz: 142,
    waterNx: 108,
    waterNz: 124,
    waterTier: 2,
    pines: 440,
    leaves: 240,
    rocks: 220,
    bushes: 180,
    boats: 14,
    clouds: 24,
    cloudPuffMin: 4,
    cloudPuffRange: 3,
    ringTubular: 28,
    ringRadial: 8,
    beads: 46,
    burstCount: 20,
    trails: true,
    trailLen: 26,
    lighthouseBeam: true,
    stars: 420,
    obstacleSubdiv: 2,
  },
  medium: {
    id: 'medium',
    label: 'MEDIUM',
    pixelRatioCap: 1.5,
    shadows: false,
    shadowMapSize: 512,
    terrainNx: 84,
    terrainNz: 98,
    waterNx: 68,
    waterNz: 80,
    waterTier: 1,
    pines: 220,
    leaves: 115,
    rocks: 100,
    bushes: 80,
    boats: 8,
    clouds: 14,
    cloudPuffMin: 3,
    cloudPuffRange: 2,
    ringTubular: 20,
    ringRadial: 6,
    beads: 30,
    burstCount: 12,
    trails: true,
    trailLen: 16,
    lighthouseBeam: true,
    stars: 200,
    obstacleSubdiv: 1,
  },
  low: {
    id: 'low',
    label: 'LOW',
    pixelRatioCap: 1,
    shadows: false,
    shadowMapSize: 0,
    terrainNx: 52,
    terrainNz: 62,
    waterNx: 40,
    waterNz: 46,
    waterTier: 0,
    pines: 95,
    leaves: 45,
    rocks: 36,
    bushes: 28,
    boats: 4,
    clouds: 8,
    cloudPuffMin: 2,
    cloudPuffRange: 2,
    ringTubular: 14,
    ringRadial: 5,
    beads: 18,
    burstCount: 8,
    trails: false,
    trailLen: 0,
    lighthouseBeam: false,
    stars: 100,
    obstacleSubdiv: 0,
  },
};

export function normalizeQuality(level) {
  return QUALITY_PRESETS[level] ? level : 'high';
}

export function getQualityPreset(level) {
  return QUALITY_PRESETS[normalizeQuality(level)];
}

const _m4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _v = new THREE.Vector3();
const _col = new THREE.Color();

// Merge an array of { geo, color, pos?, rot?, scale?, matrix?, dispose? }
// into one flat-shaded vertex-colored BufferGeometry.
export function mergeColoredParts(parts) {
  const prepared = [];
  let totalVerts = 0;

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const src = p.geo;
    const g = src.index ? src.toNonIndexed() : src;
    const count = g.attributes.position.count;
    totalVerts += count;
    prepared.push({ p, g, ownCopy: g !== src, count });
  }

  const positions = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  let vertOffset = 0;

  for (let i = 0; i < prepared.length; i++) {
    const { p, g, ownCopy, count } = prepared[i];
    let hasMatrix = false;
    if (p.matrix) {
      _m4.copy(p.matrix);
      hasMatrix = true;
    } else if (p.pos || p.rot || p.scale) {
      _pos.set(p.pos ? p.pos[0] : 0, p.pos ? p.pos[1] : 0, p.pos ? p.pos[2] : 0);
      if (p.rot) _euler.set(p.rot[0], p.rot[1], p.rot[2], 'XYZ');
      else _euler.set(0, 0, 0, 'XYZ');
      _quat.setFromEuler(_euler);
      _scale.set(p.scale ? p.scale[0] : 1, p.scale ? p.scale[1] : 1, p.scale ? p.scale[2] : 1);
      _m4.compose(_pos, _quat, _scale);
      hasMatrix = true;
    }

    const posAttr = g.attributes.position;
    const srcColAttr = g.attributes.color;
    if (!srcColAttr) _col.setHex(p.color !== undefined ? p.color : 0xffffff);
    const shade = p.shade !== undefined ? p.shade : 1;

    for (let v = 0; v < count; v++) {
      _v.fromBufferAttribute(posAttr, v);
      if (hasMatrix) _v.applyMatrix4(_m4);
      const o = (vertOffset + v) * 3;
      positions[o] = _v.x;
      positions[o + 1] = _v.y;
      positions[o + 2] = _v.z;

      if (srcColAttr) {
        colors[o] = srcColAttr.getX(v) * shade;
        colors[o + 1] = srcColAttr.getY(v) * shade;
        colors[o + 2] = srcColAttr.getZ(v) * shade;
      } else {
        colors[o] = _col.r * shade;
        colors[o + 1] = _col.g * shade;
        colors[o + 2] = _col.b * shade;
      }
    }

    vertOffset += count;
    if (ownCopy) g.dispose();
    if (p.dispose !== false) p.geo.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.computeVertexNormals();
  return out;
}

// Merge an array of { geo, pos?, rot?, scale?, dispose? } (or raw BufferGeometries) into one BufferGeometry.
export function mergeSimpleGeos(items) {
  const prepared = [];
  let totalVerts = 0;

  for (let i = 0; i < items.length; i++) {
    const it = items[i].isBufferGeometry ? { geo: items[i], dispose: true } : items[i];
    const src = it.geo;
    const g = src.index ? src.toNonIndexed() : src;
    totalVerts += g.attributes.position.count;
    prepared.push({ it, g, ownCopy: g !== src, count: g.attributes.position.count });
  }

  const positions = new Float32Array(totalVerts * 3);
  let vertOffset = 0;

  for (let i = 0; i < prepared.length; i++) {
    const { it, g, ownCopy, count } = prepared[i];
    let hasMatrix = false;
    if (it.pos || it.rot || it.scale) {
      _pos.set(it.pos ? it.pos[0] : 0, it.pos ? it.pos[1] : 0, it.pos ? it.pos[2] : 0);
      if (it.rot) _euler.set(it.rot[0], it.rot[1], it.rot[2], 'XYZ');
      else _euler.set(0, 0, 0, 'XYZ');
      _quat.setFromEuler(_euler);
      _scale.set(it.scale ? it.scale[0] : 1, it.scale ? it.scale[1] : 1, it.scale ? it.scale[2] : 1);
      _m4.compose(_pos, _quat, _scale);
      hasMatrix = true;
    }

    const posAttr = g.attributes.position;
    for (let v = 0; v < count; v++) {
      _v.fromBufferAttribute(posAttr, v);
      if (hasMatrix) _v.applyMatrix4(_m4);
      const o = (vertOffset + v) * 3;
      positions[o] = _v.x;
      positions[o + 1] = _v.y;
      positions[o + 2] = _v.z;
    }

    vertOffset += count;
    if (ownCopy) g.dispose();
    if (it.dispose !== false) it.geo.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.computeVertexNormals();
  return out;
}

export function freezeStatic(obj) {
  obj.updateMatrix();
  obj.matrixAutoUpdate = false;
  return obj;
}
