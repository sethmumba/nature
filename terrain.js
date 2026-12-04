import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';

const noise = new ImprovedNoise();
const { smoothstep, lerp } = THREE.MathUtils;

// Must match the swamp position in water.js
const SWAMP = { x: 34, z: -40 };

const MUD = new THREE.Color(0x5a4433);
const GRASS = new THREE.Color(0x6aa84f);
const ROCK = new THREE.Color(0x7a7266);

// River centreline, shared with water.js
export function riverX(z) {
  return 14 * Math.sin(z * 0.05) + 7 * Math.sin(z * 0.13 + 2);
}

function height(x, z) {
  const d = Math.abs(x - riverX(z));
  const hills = smoothstep(d, 6, 90) * 20;
  const rough =
    noise.noise(x * 0.025, z * 0.025, 0.5) * 8 +
    noise.noise(x * 0.07, z * 0.07, 3.5) * 2;
  const bed = (1 - smoothstep(d, 5, 9)) * 3;
  let h = hills + rough * smoothstep(d, 7, 35) - bed;

  // Swamp basin: flat floor, raised rim, then blend into the hills
  const r = Math.hypot(x - SWAMP.x, z - SWAMP.z);
  if (r < 28) {
    const basin = lerp(-2.8, 0.8, smoothstep(r, 9, 14));
    h = lerp(basin, h, smoothstep(r, 14, 28));
  }
  return h;
}

export function createTerrain() {
  const geo = new THREE.PlaneGeometry(220, 220, 256, 256);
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
  return mesh;
}