import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';
import { applyWhite } from './whiten.js';

const noise = new ImprovedNoise();
const { smoothstep, lerp, clamp } = THREE.MathUtils;

// Must match the swamp position in water.js
const SWAMP = { x: 34, z: -40 };

// ground palette
const MUD = new THREE.Color(0x5a4433);
const LUSH = new THREE.Color(0x5f9f45);      // rich meadow green
const MEADOW = new THREE.Color(0x7fb05a);    // lighter, sunnier grass
const DRY = new THREE.Color(0xa6a65a);       // dry, yellowish patches
const HIGHLAND = new THREE.Color(0x6e8a52);  // cooler, tougher grass higher up
const DIRT = new THREE.Color(0x7c6246);
const SAND = new THREE.Color(0xb7a77d);      // river banks
const GRAVEL = new THREE.Color(0x6b665c);    // river bed
const BOG = new THREE.Color(0x3f4a2a);       // swamp moss and peat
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

  // Fine ground detail: small bumps and hummocks (faded out near the water
  // so the river banks and the waterline stay exactly as before)
  h += (noise.noise(x * 0.13, z * 0.13, 9.1) * 0.35 +
        noise.noise(x * 0.31, z * 0.31, 4.7) * 0.12) * smoothstep(d, 9, 20);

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
  const SEG = 400;
  const W = SEG + 1; // vertices per row
  const geo = new THREE.PlaneGeometry(600, 600, SEG, SEG);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const heights = new Float32Array(pos.count);

  // pass 1: heights
  for (let i = 0; i < pos.count; i++) {
    const h = height(pos.getX(i), pos.getZ(i));
    pos.setY(i, h);
    heights[i] = h;
  }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;

  // pass 2: colours, using height, slope, distance to water and local shape
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const grass = new THREE.Color();
  const rockCol = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = heights[i];
    const d = Math.abs(x - riverX(z));
    const slope = 1 - nrm.getY(i); // 0 flat .. 1 vertical

    const n1 = noise.noise(x * 0.08, z * 0.08, 0);
    const patch = noise.noise(x * 0.012, z * 0.012, 11);  // big colour regions
    const dry = noise.noise(x * 0.03, z * 0.03, 21);
    const fine = noise.noise(x * 0.45, z * 0.45, 5);      // grain

    // meadow colour: lush to sunny to dry, cooler with altitude
    grass.copy(LUSH)
      .lerp(MEADOW, smoothstep(patch, -0.1, 0.5))
      .lerp(DRY, smoothstep(dry, 0.2, 0.7) * 0.55)
      .lerp(HIGHLAND, smoothstep(h, 10, 24) * 0.6);

    // mud near the waterline, grass above it
    c.copy(MUD).lerp(grass, smoothstep(h + n1, -2, 0.5));

    // bare dirt patches on gentle ground
    const dirt = smoothstep(noise.noise(x * 0.05, z * 0.05, 33), 0.35, 0.65) *
      smoothstep(h, 0.5, 3) * (1 - smoothstep(slope, 0.1, 0.25));
    c.lerp(DIRT, dirt * 0.6);

    // river: sandy banks, gravel bed
    const sand = smoothstep(h, 1.2, 0.2) * (1 - smoothstep(d, 8, 16));
    c.lerp(SAND, sand * (0.55 + 0.25 * fine));
    c.lerp(GRAVEL, smoothstep(h, -1.5, -2.6) * (1 - smoothstep(d, 6, 9)));

    // swamp: peat and moss
    const rs = Math.hypot(x - SWAMP.x, z - SWAMP.z);
    c.lerp(BOG, (1 - smoothstep(rs, 14, 40)) * smoothstep(h, 1.5, 0) * 0.85);

    // rock on steep slopes and on the high mountains
    rockCol.copy(ROCK).offsetHSL(0, 0, fine * 0.06 + n1 * 0.04);
    const rock = Math.max(smoothstep(slope, 0.12, 0.3), smoothstep(h, 24, 30));
    c.lerp(rockCol, rock);

    // fake ambient occlusion: dark in hollows, a little lighter on crests
    const l = Math.max(i - 2, 0), r = Math.min(i + 2, pos.count - 1);
    const u = Math.max(i - 2 * W, 0), dn = Math.min(i + 2 * W, pos.count - 1);
    const cavity = h - (heights[l] + heights[r] + heights[u] + heights[dn]) / 4;
    c.multiplyScalar(clamp(1 + cavity * 0.22, 0.72, 1.08));

    c.offsetHSL(0, n1 * 0.025, n1 * 0.04 + fine * 0.015);
    c.toArray(colors, i * 3);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mesh = new THREE.Mesh(geo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  mesh.receiveShadow = true;
  applyWhite(mesh, { slope: true });
  return mesh;
}