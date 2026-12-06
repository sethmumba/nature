import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';
import { applyWhite } from './whiten.js';
import { state } from './state.js';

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

// ---- Waterfall -------------------------------------------------------------
// A rocky bluff beside the river: a stream crosses its top, drops over the lip
// into a plunge pool, and the pool drains back into the river.
const WATER_Y = -1.9;   // river surface at the default level (see water.js)
const FALL_Z = 45;      // position along the river
const FALL_SIDE = -1;   // -1 or 1: which bank the bluff stands on
const LIP = 22;         // distance of the cliff edge from the river centre
const TOP = 15;         // height of the bluff
const STREAM_END = 42;  // where the upper stream emerges from the rocks
const POOL = 15;        // distance of the plunge pool centre from the river

export function riverX(z) {
  return 14 * Math.sin(z * 0.05) + 7 * Math.sin(z * 0.13 + 2);
}

const fallX = (s) => riverX(FALL_Z) + FALL_SIDE * s;
export const waterfallPool = { side: FALL_SIDE, z: FALL_Z, distance: POOL, radius: 8.5 };
export const waterfallPosition = { x: fallX(POOL + 2), y: WATER_Y, z: FALL_Z };

function addWaterfallLand(x, z, h) {
  const s = (x - riverX(FALL_Z)) * FALL_SIDE;
  const w = z - FALL_Z;
  if (s < 0 || s > 75 || Math.abs(w) > 34) return h;

  // bluff with a ragged, nearly vertical face (straight where the water drops)
  const ragged = noise.noise(z * 0.17, 0.3, 14.2) * 3 * smoothstep(Math.abs(w), 3, 8);
  const face = smoothstep(s + ragged, LIP - 2.6, LIP);
  const sides = 1 - smoothstep(Math.abs(w) + noise.noise(x * 0.11, z * 0.11, 6.6) * 5, 9, 27);
  const back = 1 - smoothstep(s, STREAM_END + 2, 72);
  const crown = TOP + noise.noise(x * 0.09, z * 0.09, 8.8) * 1.8 * smoothstep(Math.abs(w), 3, 7) +
    smoothstep(Math.abs(w), 2.5, 7) * 0.9;
  h = lerp(h, Math.max(h, crown), face * sides * back);

  // stream channel across the top
  const channel = (1 - smoothstep(Math.abs(w), 2.2, 4)) *
    smoothstep(s, LIP - 0.3, LIP) * (1 - smoothstep(s, STREAM_END, STREAM_END + 4));
  h = lerp(h, TOP - 1, channel);

  // plunge pool and its outlet to the river
  const pool = 1 - smoothstep(Math.hypot(s - POOL, w * 0.85), 5, 10);
  const outlet = (1 - smoothstep(Math.abs(w), 3, 7)) * (1 - smoothstep(s, POOL, POOL + 3));
  const dig = Math.max(pool, outlet) * (1 - smoothstep(s, LIP - 2.8, LIP - 1.6));
  return lerp(h, Math.min(h, -3.2), dig);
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
  return addWaterfallLand(x, z, h);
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
    // layered strata on cliff faces
    const strata = Math.sin(h * 2.3 + noise.noise(x * 0.1, z * 0.1, 40) * 4) * 0.5 +
      Math.sin(h * 5.7 + n1 * 3) * 0.25;
    rockCol.offsetHSL(strata * 0.012, 0, strata * 0.05);
    c.lerp(rockCol, rock);

    // moss and wet, dark stone around the waterfall
    const fd = Math.hypot(x - fallX(LIP - 3), z - FALL_Z);
    const wet = 1 - smoothstep(fd, 5, 20);
    c.lerp(BOG, wet * smoothstep(noise.noise(x * 0.3, z * 0.3 + h * 0.4, 51), -0.1, 0.4) * 0.8);
    c.multiplyScalar(1 - wet * 0.3);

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
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      map: detailTexture(150),
      bumpMap: detailTexture(150),
      bumpScale: 0.6,
    }));
  mesh.receiveShadow = true;
  applyWhite(mesh, { slope: true });
  mesh.add(createRocks(), createWaterfall());
  return mesh;
}
// Tiling grain so the ground keeps detail close up.
function detailTexture(repeat) {
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const v = clamp(228 + noise.noise(x / 8, y / 8, 0.4) * 34 +
        noise.noise(x / 2, y / 2, 7.7) * 26 + (Math.random() - 0.5) * 22, 0, 255);
      data.set([v, v, v, 255], (y * N + x) * 4);
    }
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// Boulders along the cliff foot, pool rim, lip and stream source.
function createRocks() {
  const geo = new THREE.IcosahedronGeometry(1, 4);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + noise.noise(v.x * 1.4, v.y * 1.4, v.z * 1.4) * 0.55 +
      noise.noise(v.x * 4, v.y * 4, v.z * 4) * 0.14);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();

  const spots = []; // [distance from river, offset along river, size, height or null]
  const rnd = (a, b) => a + Math.random() * (b - a);
  const side = () => (Math.random() < 0.5 ? -1 : 1);
  for (let i = 0; i < 70; i++) spots.push([rnd(LIP - 4, LIP - 1), side() * rnd(5, 18), rnd(0.4, 1.7), null]);
  for (let i = 0; i < 40; i++) {
    const a = rnd(0, Math.PI * 2);
    const s = POOL + Math.cos(a) * rnd(7, 9.5);
    const w = Math.sin(a) * rnd(8, 11);
    if (s > 9 && s < LIP) spots.push([s, w, rnd(0.3, 1.1), null]);
  }
  for (let i = 0; i < 90; i++) spots.push([LIP - 0.6 + rnd(-0.4, 1.4), side() * rnd(3.4, 9), rnd(0.8, 1.8), rnd(0, TOP - 0.5)]);
  for (let i = 0; i < 24; i++) spots.push([rnd(LIP + 1, STREAM_END), side() * rnd(2.6, 4), rnd(0.3, 0.9), null]);
  for (let i = 0; i < 14; i++) spots.push([STREAM_END + rnd(0, 3), rnd(-3, 3), rnd(0.9, 1.9), null]);
  for (let i = 0; i < 6; i++) spots.push([LIP - rnd(4.5, 7), rnd(-2.5, 2.5), rnd(0.5, 1.1), WATER_Y - 0.2]);

  const rocks = new THREE.InstancedMesh(geo,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, map: detailTexture(3), bumpMap: detailTexture(3), bumpScale: 1.2 }),
    spots.length);
  const m = new THREE.Object3D();
  const col = new THREE.Color();
  spots.forEach(([s, w, size, y], i) => {
    const x = fallX(s), z = FALL_Z + w;
    m.position.set(x, y ?? height(x, z) + size * 0.2, z);
    m.rotation.set(rnd(-0.3, 0.3), rnd(0, 6.3), rnd(-0.3, 0.3));
    m.scale.set(size * rnd(0.8, 1.3), size * rnd(0.55, 0.9), size * rnd(0.8, 1.3));
    m.updateMatrix();
    rocks.setMatrixAt(i, m.matrix);
    rocks.setColorAt(i, col.copy(ROCK).offsetHSL(0, 0, rnd(-0.12, 0.04)));
  });
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  return rocks;
}

// Streaked, partly transparent water that scrolls along the V direction.
function streakTexture(coverage) {
  const W = 128, H = 512;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const a = (y / H) * Math.PI * 2;
    for (let x = 0; x < W; x++) {
      // sampled on a circle in V so the texture tiles without a seam
      const n = noise.noise(x * 0.17, Math.cos(a) * 3, Math.sin(a) * 3) * 0.75 +
        noise.noise(x * 0.43, Math.cos(a) * 11, Math.sin(a) * 11) * 0.45;
      const v = clamp((n + coverage) * 360, 0, 255);
      data.set([v, v, v, 255], (y * W + x) * 4);
    }
  }
  const t = new THREE.DataTexture(data, W, H);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// A grid whose shape comes from at(u, v), with soft side edges.
function sheet(cols, rows, at) {
  const geo = new THREE.PlaneGeometry(1, 1, cols, rows);
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  const rgba = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i), v = 1 - uv.getY(i);
    const [x, y, z, alpha = 1] = at(u, v);
    p.setXYZ(i, x, y, z);
    uv.setXY(i, u, v);
    rgba.set([1, 1, 1, alpha * smoothstep(Math.min(u, 1 - u), 0, 0.2)], i * 4);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  geo.computeVertexNormals();
  return geo;
}

function createWaterfall() {
  const group = new THREE.Group();
  const flows = [];

  const addFlow = (geo, { color, opacity, coverage, speed, repeat }) => {
    const tex = streakTexture(coverage);
    tex.repeat.set(1, repeat);
    const mat = new THREE.MeshStandardMaterial({
      color, opacity, alphaMap: tex, vertexColors: true, transparent: true,
      depthWrite: false, side: THREE.DoubleSide, roughness: 0.3,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 2;
    group.add(mesh);
    flows.push({ tex, speed });
    return mesh;
  };

  const topY = TOP - 0.45;
  const drop = topY - (WATER_Y - 0.6); // ends just under the surface

  // three falling layers following a projectile arc from the lip
  const layers = [
    { width: 4.2, reach: 4.2, color: 0x8fc4cc, opacity: 0.85, coverage: 0.62, speed: 0.75, repeat: 1.6 },
    { width: 4.6, reach: 4.8, color: 0xdff3f5, opacity: 0.9, coverage: 0.28, speed: 1.15, repeat: 1.3 },
    { width: 3.4, reach: 5.6, color: 0xffffff, opacity: 0.7, coverage: 0.08, speed: 1.55, repeat: 1.0 },
  ];
  for (const l of layers) {
    addFlow(sheet(24, 48, (u, v) => {
      const spread = 1 + v * 0.45;
      const wobble = noise.noise(u * 6, v * 5, l.reach) * v * 0.9;
      const s = LIP + 0.1 - l.reach * v + wobble - Math.sin(u * Math.PI) * v * 0.7;
      return [fallX(s), topY - drop * v * v, FALL_Z + (u - 0.5) * l.width * spread];
    }), l);
  }

  // upper stream
  addFlow(sheet(10, 40, (u, v) => {
    const s = lerp(STREAM_END + 1, LIP + 0.1, v);
    return [fallX(s), topY + noise.noise(u * 5, s * 0.8, 2) * 0.07, FALL_Z + (u - 0.5) * 4.4,
      smoothstep(v, 0, 0.12)];
  }), { color: 0x7fb3b8, opacity: 0.9, coverage: 0.5, speed: 0.4, repeat: 4 });

  // churning foam where the water lands
  const hitS = LIP - 4.8;
  const foam = addFlow(sheet(24, 24, (u, v) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    return [fallX(hitS + (v - 0.5) * 8), WATER_Y + 0.1 + Math.max(0, 1 - r * 2) * 0.35,
      FALL_Z + (u - 0.5) * 10, 1 - smoothstep(r, 0.3, 1)];
  }), { color: 0xffffff, opacity: 0.95, coverage: 0.35, speed: 0.5, repeat: 2 });

  // spray and drifting mist
  const dot = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 64 * 64; i++) {
    const r = Math.hypot((i % 64) - 31.5, Math.floor(i / 64) - 31.5) / 31.5;
    dot.set([255, 255, 255, Math.pow(Math.max(0, 1 - r), 1.6) * 255], i * 4);
  }
  const dotTex = new THREE.DataTexture(dot, 64, 64);
  dotTex.magFilter = dotTex.minFilter = THREE.LinearFilter;
  dotTex.needsUpdate = true;

  const particles = (count, size, opacity, spawn, gravity) => {
    const pos = new Float32Array(count * 3);
    const list = Array.from({ length: count }, () => {
      const q = spawn();
      q.age = Math.random() * q.life;
      return q;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ map: dotTex, size, opacity, transparent: true, depthWrite: false });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 3;
    group.add(points);
    return {
      mat,
      points,
      step(dt) {
        list.forEach((q, i) => {
          q.age += dt;
          if (q.age > q.life) Object.assign(q, spawn(), { age: 0 });
          const a = q.age;
          pos[i * 3] = q.x + q.vx * a;
          pos[i * 3 + 1] = q.y + q.vy * a - 0.5 * gravity * a * a;
          pos[i * 3 + 2] = q.z + q.vz * a;
        });
        geo.attributes.position.needsUpdate = true;
      },
    };
  };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const spray = particles(500, 0.32, 0.8, () => ({
    x: fallX(hitS + rnd(-0.8, 0.8)), y: WATER_Y + 0.2, z: FALL_Z + rnd(-2.8, 2.8),
    vx: -FALL_SIDE * rnd(-0.5, 3), vy: rnd(1.5, 5.5), vz: rnd(-1.8, 1.8), life: rnd(0.4, 1.1),
  }), 9.8);
  const mist = particles(110, 4.2, 0.12, () => ({
    x: fallX(hitS + rnd(-2, 2)), y: WATER_Y + rnd(0, 1.5), z: FALL_Z + rnd(-3.5, 3.5),
    vx: -FALL_SIDE * rnd(0.2, 1.3), vy: rnd(0.4, 1.4), vz: rnd(-0.6, 0.6), life: rnd(2.5, 5),
  }), 0);

  // Animates itself while rendering, so no changes to your main loop are needed.
  let last = performance.now();
  let lights = null;
  foam.frustumCulled = false;
  foam.onBeforeRender = (renderer, scene) => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    for (const f of flows) f.tex.offset.y = (f.tex.offset.y - f.speed * dt) % 1;
    foam.material.alphaMap.offset.x = Math.sin(now * 0.0011) * 0.08;
    // foam and spray ride on the river as its level changes
    const rise = (Number.isFinite(state.riverLevel) ? state.riverLevel : 0.5) - 0.5;
    foam.position.y = spray.points.position.y = mist.points.position.y = rise;
    spray.step(dt);
    mist.step(dt);
    // particles are unlit, so dim them to match the scene (night, storms)
    if (!lights) {
      lights = [];
      scene.traverse((o) => { if (o.isDirectionalLight || o.isHemisphereLight || o.isAmbientLight) lights.push(o); });
    }
    const level = lights.length ? clamp(lights.reduce((n, l) => n + l.intensity, 0) / 2.5, 0.08, 1) : 1;
    spray.mat.color.setScalar(level);
    mist.mat.color.setScalar(level);
  };
  return group;
}