import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';
import { applyWhite } from './whiten.js';

const noise = new ImprovedNoise();
const { smoothstep, lerp } = THREE.MathUtils;

// Must match the swamp position in water.js
const SWAMP = { x: 34, z: -40 };

const MUD = new THREE.Color(0x5a4433);
const GRASS = new THREE.Color(0x6aa84f);
const ROCK = new THREE.Color(0x7a7266);

export function riverX(z) {
  return 14 * Math.sin(z * 0.05) + 7 * Math.sin(z * 0.13 + 2);
}

export function height(x, z) {
  const d = Math.abs(x - riverX(z));
  const hills = smoothstep(d, 6, 90) * 20;
  const rough =
    noise.noise(x * 0.025, z * 0.025, 0.5) * 8 +
    noise.noise(x * 0.07, z * 0.07, 3.5) * 2;
  const bed = (1 - smoothstep(d, 5, 9)) * 3;
  let h = hills + rough * smoothstep(d, 7, 35) - bed;

  // Distant mountains hide the edge of the land
  const edge = smoothstep(Math.hypot(x, z), 130, 280);
  h += edge * (22 + noise.noise(x * 0.015, z * 0.015, 7.5) * 18) * smoothstep(d, 12, 70);

  // Swamp with an uneven shoreline and gentle sides
  const r = Math.hypot(x - SWAMP.x, z - SWAMP.z) *
    (1 + noise.noise(x * 0.09, z * 0.09, 2.2) * 0.5);
  if (r < 40) {
    const basin = lerp(-2.8, 0.2, smoothstep(r, 9, 15));
    h = lerp(basin, h, smoothstep(r, 14, 40));
  }
  return h;
}

export function createTerrain() {
  const geo = new THREE.PlaneGeometry(600, 600, 400, 400);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = height(x, z);
    pos.setY(i, h);

    const n = noise.noise(x * 0.08, z * 0.08, 0);
    c.copy(MUD)
      .lerp(GRASS, smoothstep(h + n, -2, 0.5))
      .lerp(ROCK, smoothstep(h, 24, 30));
    c.offsetHSL(0, n * 0.025, n * 0.04);
    c.toArray(colors, i * 3);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo,
    new THREE.MeshStandardMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  applyWhite(mesh, { slope: true });
  return mesh;
}