import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';
import { riverX } from './terrain.js';
import { state } from './state.js';

const { smoothstep } = THREE.MathUtils;

// ---------------------------------------------------------------------------
// River centreline is shared with terrain.js (riverX). The water surface is a
// flat ribbon following that same centreline, so it always sits inside the
// river channel and never gaps at the banks.
// ---------------------------------------------------------------------------

const WATER_Y_BASE = -2.4; // surface y = WATER_Y_BASE + riverLevel
const RIVER_WIDTH = 24;    // wide enough that edges always sit on dry land
const Z_START = 60;        // near end of the river
const Z_END = -105;        // far end (river runs away from the camera)
const Z_STEP = 1;

const noise = new ImprovedNoise();

function createNormalMap() {
  const size = 128;
  const data = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const x = (i % size) * 0.07;
    const y = Math.floor(i / size) * 0.07;
    data[i] = noise.noise(x, y, 0);
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = data[y * size + ((x + 1) % size)] - data[i];
      const dy = data[((y + 1) % size) * size + x] - data[i];
      const len = Math.sqrt(dx * dx + dy * dy + 1);
      const base = i * 4;
      img.data[base] = ((-dx / len) + 1) * 127.5;   // r
      img.data[base + 1] = ((-dy / len) + 1) * 127.5; // g
      img.data[base + 2] = (1 / len) * 127.5 + 127.5; // b
      img.data[base + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 24);
  return tex;
}

const normalMap = createNormalMap();

const riverMaterial = new THREE.MeshStandardMaterial({
  color: 0x4a8ea8,   // river blue
  transparent: true,
  opacity: 0.82,
  metalness: 0,
  roughness: 0.14,   // low roughness, slight sheen
  normalMap,
  normalScale: new THREE.Vector2(1.1, 1.1),
});

const swampMaterial = new THREE.MeshStandardMaterial({
  color: 0x719562,   // muddy, greener swamp water
  transparent: true,
  opacity: 0.88,
  metalness: 0,
  roughness: 0.22,
  normalMap,
  normalScale: new THREE.Vector2(0.35, 0.35),
});

function buildRibbon() {
  const positions = [];
  const uvs = [];
  const indices = [];
  let vertex = 0;

  for (let z = Z_START; z >= Z_END; z -= Z_STEP) {
    const cx = riverX(z);
    const half = RIVER_WIDTH / 2;
    const v = (Z_START - z) / (Z_START - Z_END); // 0 near -> 1 far (downstream)

    positions.push(cx - half, 0, z, cx + half, 0, z);
    uvs.push(0, v, 1, v);

    if (z < Z_START) {
      // two triangles stitching this strip to the previous one
      indices.push(vertex - 2, vertex, vertex - 1, vertex - 1, vertex, vertex + 1);
    }
    vertex += 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createRiver() {
  const mesh = new THREE.Mesh(buildRibbon(), riverMaterial);
  mesh.renderOrder = 1; // draw after terrain, before sky/stars
  return mesh;
}

function createSwamp() {
  // Flat still basin beside the river, bed around y = -2.
  const geo = new THREE.CircleGeometry(15, 80);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, swampMaterial);
  mesh.position.set(34, 0, -40); // beside the river, mid-valley
  mesh.renderOrder = 1;
  return mesh;
}

export function createWater() {
  const group = new THREE.Group();
  const river = createRiver();
  const swamp = createSwamp();
  group.add(river, swamp);

  let flowOffset = 0;

  return {
    group,
    river,
    swamp,
    update(dt) {
      // Surface height follows riverLevel smoothly (state already smooths it).
      const level = Number.isFinite(state.riverLevel) ? state.riverLevel : 0.5;
      const y = WATER_Y_BASE + level;
      group.position.y = y;

      // Ripples flow downstream; wind speed makes them stronger.
      const baseFlow = 0.12;
      const windFlow = state.wind.speed * 0.018;
      flowOffset += (baseFlow + windFlow) * dt;
      normalMap.offset.y = flowOffset;

      // Stronger wind -> stronger ripple normals.
      const strength = 0.9 + state.wind.speed * 0.035;
      riverMaterial.normalScale.set(strength, strength);
    },
  };
}
