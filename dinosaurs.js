import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { height, riverX } from './terrain.js';
import { state } from './state.js';
import { daylight } from './birdlife.js';

// ---- Dinosaurs ---------------------------------------------------------------
// Walkers: 2 long-necked sauropods, 2 triceratops, 1 T. rex.
// Flyers:  3 pterosaurs (technically not dinosaurs).
//
// Walkers follow the terrain (they tilt with the slope), avoid water and steep
// slopes, graze/scan/rest, react to weather and nearby predators/prey, lie
// down at night, and brace in storms. Pterosaurs soar, flap, circle thermals,
// bank into turns, and land on elevated clearings at night or in storms.

const CENTER = { x: 0, z: -20 };
const ROAM = 105;
const SWAMP = { x: 34, z: -40 };
const MAX_H = 22;
const PTERO_COUNT = 3;

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (cur, target, lambda, dt) => lerp(cur, target, 1 - Math.exp(-lambda * dt));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wrapPi = (a) => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};
const hash = (n) => {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

// ---------------------------------------------------------------------------
// Procedural scale & membrane textures (zero external asset dependencies)
// ---------------------------------------------------------------------------
function createScaleTextures() {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  cCtx.fillStyle = '#c8c8c8';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#505050';
  bCtx.fillRect(0, 0, size, size);

  const rows = 18;
  const cols = 18;
  const cellW = size / cols;
  const cellH = size / rows;

  for (let r = -1; r <= rows; r++) {
    const rowShift = (Math.abs(r) % 2) * (cellW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const n = hash(r * 31.7 + c * 17.3);
      const cx = c * cellW + rowShift + (n - 0.5) * 2.2;
      const cy = r * cellH + (hash(r * 7.1 + c * 43.9) - 0.5) * 2.2;
      const radX = cellW * (0.48 + n * 0.14);
      const radY = cellH * (0.46 + (1 - n) * 0.14);

      const shade = Math.floor(175 + n * 65);
      cCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
      cCtx.beginPath();
      cCtx.ellipse(cx, cy, radX, radY, (n - 0.5) * 0.25, 0, TAU);
      cCtx.fill();

      cCtx.strokeStyle = 'rgba(40,35,28,0.35)';
      cCtx.lineWidth = 1.2;
      cCtx.stroke();

      const bShade = Math.floor(130 + n * 120);
      const grad = bCtx.createRadialGradient(cx, cy, radX * 0.1, cx, cy, radX * 1.15);
      grad.addColorStop(0, `rgb(${bShade},${bShade},${bShade})`);
      grad.addColorStop(1, 'rgb(45,45,45)');
      bCtx.fillStyle = grad;
      bCtx.beginPath();
      bCtx.ellipse(cx, cy, radX, radY, 0, 0, TAU);
      bCtx.fill();
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 4);
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(4, 4);

  return { map, bumpMap };
}

function createMembraneTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#d8d0c4';
  ctx.fillRect(0, 0, size, size);

  // Subtle branching wing veins/creases
  ctx.strokeStyle = 'rgba(70, 48, 34, 0.28)';
  for (let i = 0; i < 16; i++) {
    const y0 = (i / 15) * size;
    ctx.lineWidth = i % 3 === 0 ? 2.2 : 1.1;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    ctx.bezierCurveTo(
      size * 0.35,
      y0 + Math.sin(i * 1.7) * 14,
      size * 0.7,
      y0 - Math.cos(i * 1.3) * 18,
      size,
      y0 + (hash(i) - 0.5) * 24
    );
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const { map: scaleMap, bumpMap: scaleBump } = createScaleTextures();
const membraneTex = createMembraneTexture();

const matSolid = new THREE.MeshStandardMaterial({
  vertexColors: true,
  map: scaleMap,
  bumpMap: scaleBump,
  bumpScale: 0.045,
  flatShading: false,
  roughness: 0.82,
  metalness: 0.02,
});

const matWing = new THREE.MeshStandardMaterial({
  vertexColors: true,
  map: membraneTex,
  bumpMap: membraneTex,
  bumpScale: 0.02,
  flatShading: false,
  roughness: 0.76,
  metalness: 0.02,
  side: THREE.DoubleSide,
});

// ---------------------------------------------------------------------------
// Geometry helpers. Local frame: +X forward, +Y up, +Z right.
// ---------------------------------------------------------------------------
const SANDY = new THREE.Color(0xe0d4b4);

function paint(geo, top, belly, opt = {}) {
  const { stripe = 0, stripeFreq = 2.4, speckle = 0.06, ridge = 0 } = opt;
  if (geo.index) geo = geo.toNonIndexed();
  if (!geo.attributes.uv) {
    const count = geo.attributes.position.count;
    const uvArr = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      uvArr[i * 2] = geo.attributes.position.getX(i) * 0.35 + 0.5;
      uvArr[i * 2 + 1] = geo.attributes.position.getZ(i) * 0.35 + 0.5;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  }
  geo.computeVertexNormals();

  const p = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const cTop = new THREE.Color(top);
  const cBelly = belly == null ? cTop.clone().lerp(SANDY, 0.48) : new THREE.Color(belly);
  const c = new THREE.Color();
  const arr = new Float32Array(p.count * 3);

  for (let i = 0; i < p.count; i++) {
    const ny = nrm.getY(i);
    const x = p.getX(i);
    const z = p.getZ(i);
    c.copy(cBelly).lerp(cTop, smooth(-0.45, 0.45, ny));

    let k = 1 + (hash(i * 1.7 + x * 3.1 + z * 2.3) - 0.5) * 2 * speckle;
    if (stripe > 0) {
      const band = Math.max(0, Math.sin(x * stripeFreq + Math.abs(z) * 0.6));
      k *= 1 - stripe * smooth(0.05, 0.65, ny) * Math.pow(band, 1.4);
    }
    if (ridge > 0) {
      k *= 1 + ridge * smooth(0.65, 0.98, ny);
    }

    arr[i * 3] = clamp(c.r * k, 0, 1);
    arr[i * 3 + 1] = clamp(c.g * k, 0, 1);
    arr[i * 3 + 2] = clamp(c.b * k, 0, 1);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function ell(rx, ry, rz, x = 0, y = 0, z = 0, w = 18, h = 14) {
  const g = new THREE.SphereGeometry(1, w, h);
  g.scale(rx, ry, rz);
  g.translate(x, y, z);
  return g;
}

function seg(len, r0, r1, sides = 12) {
  const g = new THREE.CylinderGeometry(r1, r0, len, sides, 2);
  g.rotateZ(-Math.PI / 2);
  g.translate(len / 2, 0, 0);
  return g;
}

function leg(len, rTop, rBot, sides = 12) {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, sides, 2);
  g.translate(0, -len / 2, 0);
  return g;
}

function cone(r, len, sides = 10) {
  const g = new THREE.ConeGeometry(r, len, sides);
  g.rotateZ(-Math.PI / 2);
  g.translate(len / 2, 0, 0);
  return g;
}

function horn(x, y, z, len, r, pitch, yaw) {
  const g = cone(r, len, 10);
  g.rotateZ(pitch);
  g.rotateY(yaw);
  g.translate(x, y, z);
  return g;
}

function tooth(x, y, z, up, scale = 1) {
  const g = new THREE.ConeGeometry(0.042 * scale, 0.22 * scale, 7);
  if (!up) g.rotateZ(Math.PI);
  g.translate(x, y, z);
  return g;
}

const G = (x = 0, y = 0, z = 0) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  return g;
};

function mk(geos, mat = matSolid) {
  const geo = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function makeChain(parent, at, n, len, r0, r1, color, opt = {}) {
  const segs = [];
  let prev = parent;
  for (let i = 0; i < n; i++) {
    const g = i === 0 ? G(at[0], at[1], at[2]) : G(len, 0, 0);
    const ra = lerp(r0, r1, i / n);
    const rb = lerp(r0, r1, (i + 1) / n);
    g.add(mk([paint(seg(len, ra, rb, 12), color, opt.belly, opt)]));
    prev.add(g);
    segs.push(g);
    prev = g;
  }
  return segs;
}

function quadLeg(parent, x, y, z, len, rTop, rBot, color, footR, toeCount = 3) {
  const g = G(x, y, z);
  const parts = [
    paint(leg(len * 0.56, rTop, rTop * 0.84, 12), color, null, { ridge: 0.08 }),
    paint(leg(len * 0.46, rTop * 0.82, rBot, 12), color, null),
  ];
  const foot = new THREE.CylinderGeometry(footR * 0.92, footR * 1.06, 0.26, 12);
  foot.translate(0, -len + 0.06, 0);
  parts.push(paint(foot, 0x4a4033, 0x3b3227));

  for (let t = 0; t < toeCount; t++) {
    const spread = ((t / Math.max(1, toeCount - 1)) - 0.5) * 0.7;
    const claw = new THREE.ConeGeometry(footR * 0.18, footR * 0.55, 6);
    claw.rotateZ(-Math.PI / 2 + 0.25);
    claw.rotateY(spread);
    claw.translate(footR * 0.85, -len + 0.04, spread * footR * 0.5);
    parts.push(paint(claw, 0xded5be, 0xbfb499));
  }

  g.add(mk(parts));
  parent.add(g);
  return g;
}

// ---------------------------------------------------------------------------
// Sauropod: massive barrel torso, dorsal ridge, long expressive neck & tail.
// ---------------------------------------------------------------------------
function buildSauropod() {
  const SKIN = 0x6c8b59;
  const DARK = 0x4f6b43;
  const root = G();
  const body = G();
  root.add(body);

  const chest = G(1.4, 3.65, 0);
  body.add(chest);
  chest.add(mk([
    paint(ell(1.75, 1.45, 1.28, 0.3, 0, 0, 18, 14), SKIN, null, { stripe: 0.35, ridge: 0.12 }),
    paint(ell(1.1, 1.15, 1.0, 1.35, 0.1, 0, 14, 10), SKIN, null, { stripe: 0.3 }),
  ]));

  body.add(mk([
    paint(ell(3.35, 1.62, 1.42, 0, 3.5, 0, 20, 16), SKIN, null, { stripe: 0.35, ridge: 0.14 }),
    paint(ell(1.85, 1.4, 1.24, -1.95, 3.45, 0, 16, 12), SKIN, null, { stripe: 0.35, ridge: 0.1 }),
    paint(ell(1.25, 0.45, 0.35, 0, 4.95, 0, 12, 8), DARK, DARK),
  ]));

  const HIP = 3.0;
  const legs = [
    [1.9, 1, 0],
    [1.9, -1, Math.PI],
    [-1.9, 1, Math.PI * 0.5],
    [-1.9, -1, Math.PI * 1.5],
  ].map(([x, sz, off]) => ({
    g: quadLeg(body, x, HIP, sz * 1.02, 2.9, 0.54, 0.39, DARK, 0.56, 4),
    off,
  }));

  const NECK_N = 7;
  const NL = 1.28;
  const neckRoot = G(2.95, 4.05, 0);
  body.add(neckRoot);
  const neck = makeChain(neckRoot, [0, 0, 0], NECK_N, NL, 0.62, 0.22, SKIN, {
    stripe: 0.32,
    ridge: 0.1,
  });

  const head = G(NL, 0, 0);
  neck[NECK_N - 1].add(head);
  head.add(mk([
    paint(ell(0.64, 0.31, 0.28, 0.45, 0, 0, 14, 10), SKIN, null),
    paint(ell(0.36, 0.21, 0.21, 0.96, -0.04, 0, 12, 8), SKIN, null),
    paint(ell(0.14, 0.1, 0.14, 0.52, 0.24, 0, 10, 8), DARK, DARK),
    paint(ell(0.075, 0.075, 0.075, 0.52, 0.12, 0.22, 8, 6), 0x141414, 0x141414),
    paint(ell(0.075, 0.075, 0.075, 0.52, 0.12, -0.22, 8, 6), 0x141414, 0x141414),
  ]));

  const tailRoot = G(-3.25, 3.42, 0);
  tailRoot.rotation.y = Math.PI;
  body.add(tailRoot);
  const tail = makeChain(tailRoot, [0, 0, 0], 8, 1.38, 0.78, 0.06, SKIN, { stripe: 0.25 });

  const STAND = [0.72, -0.1, -0.09, -0.06, -0.05, -0.06, -0.22];
  const GRAZE = [0.08, -0.18, -0.24, -0.24, -0.14, -0.12, -0.18];
  const SLEEP = [0.12, -0.24, -0.24, -0.24, -0.2, -0.18, -0.24];

  function anim(c) {
    const m = c.m;
    const ph = c.phase;
    const t = c.t;
    const breath = Math.sin(t * 2.1 + c.phSeed) * (0.025 + 0.02 * m);

    chest.scale.set(1 + breath * 0.4, 1 + breath, 1 + breath * 0.9);

    for (const l of legs) {
      const s = Math.sin(ph + l.off);
      const lift = Math.max(0, Math.cos(ph + l.off));
      l.g.rotation.z = s * 0.32 * m;
      l.g.position.y = HIP + lift * 0.14 * m - c.cr * 1.45;
    }

    body.position.y = -c.cr * 1.45 + Math.abs(Math.sin(ph)) * 0.05 * m + breath * 0.35;
    body.rotation.x = Math.sin(ph) * 0.03 * m + c.alert * 0.04;

    const awake = 1 - c.cr;
    const scanYaw = Math.sin(t * 0.55 + c.phSeed) * 0.14 * c.alert * awake;

    for (let i = 0; i < NECK_N; i++) {
      const base = lerp(lerp(STAND[i], GRAZE[i], c.gr), SLEEP[i], c.cr);
      const alertLift = c.alert * (i < 3 ? 0.14 : -0.08) * awake;
      neck[i].rotation.z = base + alertLift + Math.sin(ph * 2 - i * 0.45) * 0.035 * m;
      neck[i].rotation.y =
        c.cr * 0.28 +
        (Math.sin(t * 0.42 + i * 0.55 + c.phSeed) * 0.05 + scanYaw * (i / NECK_N)) * awake;
    }

    head.rotation.z =
      lerp(lerp(-0.15, -0.52, c.gr), -0.32, c.cr) +
      Math.sin(t * 2.4 + c.phSeed) * 0.06 * c.gr * awake;
    head.rotation.y = Math.sin(t * 0.9 + c.phSeed) * 0.08 * awake;

    for (let i = 0; i < tail.length; i++) {
      const w = i / tail.length;
      tail[i].rotation.z = i === 0 ? -0.09 : -0.055;
      tail[i].rotation.y =
        Math.sin(t * 0.95 - i * 0.52 + ph * 0.5) * (0.06 + 0.065 * m + w * 0.04) * awake;
    }
  }

  return { root, anim };
}

// ---------------------------------------------------------------------------
// Triceratops: muscular quadruped with frill, beak, and three horns.
// ---------------------------------------------------------------------------
function buildTrike() {
  const SKIN = 0x8a7655;
  const DARK = 0x6d5c41;
  const hornCol = 0xeee6cf;
  const root = G();
  const body = G();
  root.add(body);

  const chest = G(1.25, 2.05, 0);
  body.add(chest);
  chest.add(mk([
    paint(ell(1.25, 1.08, 1.02, 0.15, 0, 0, 16, 12), SKIN, null, { stripe: 0.3, ridge: 0.1 }),
  ]));

  body.add(mk([
    paint(ell(2.25, 1.16, 1.12, 0, 2.0, 0, 18, 14), SKIN, null, { stripe: 0.3, ridge: 0.12 }),
    paint(ell(1.35, 1.02, 0.96, -1.5, 1.95, 0, 16, 12), SKIN, null, { stripe: 0.3 }),
  ]));

  const HIP = 1.6;
  const legs = [
    [1.45, 1, 0],
    [1.45, -1, Math.PI],
    [-1.45, 1, Math.PI * 0.5],
    [-1.45, -1, Math.PI * 1.5],
  ].map(([x, sz, off]) => ({
    g: quadLeg(body, x, HIP, sz * 0.86, 1.65, 0.39, 0.3, DARK, 0.41, 3),
    off,
  }));

  const head = G(2.2, 2.02, 0);
  body.add(head);

  const frill = ell(0.11, 1.08, 1.24, 0, 0, 0, 16, 10);
  frill.rotateZ(0.52);
  frill.translate(-0.14, 0.56, 0);

  head.add(mk([
    paint(ell(0.92, 0.64, 0.56, 0.8, 0, 0, 16, 12), SKIN, null, { ridge: 0.1 }),
    paint(ell(0.52, 0.31, 0.29, 1.56, -0.18, 0, 12, 8), 0xcdbd8e, 0xbfae7d),
    paint(frill, 0xa05a3a, 0x824429, { stripe: 0.2 }),
    paint(horn(1.0, 0.5, 0.38, 1.52, 0.13, 0.28, -0.12), hornCol, hornCol),
    paint(horn(1.0, 0.5, -0.38, 1.52, 0.13, 0.28, 0.12), hornCol, hornCol),
    paint(horn(1.56, 0.3, 0, 0.56, 0.12, 0.72, 0), hornCol, hornCol),
    paint(ell(0.075, 0.075, 0.075, 0.95, 0.2, 0.5, 8, 6), 0x141414, 0x141414),
    paint(ell(0.075, 0.075, 0.075, 0.95, 0.2, -0.5, 8, 6), 0x141414, 0x141414),
  ]));

  const tailRoot = G(-2.3, 1.95, 0);
  tailRoot.rotation.y = Math.PI;
  body.add(tailRoot);
  const tail = makeChain(tailRoot, [0, 0, 0], 5, 0.95, 0.56, 0.07, SKIN, { stripe: 0.25 });

  function anim(c) {
    const m = c.m;
    const ph = c.phase;
    const t = c.t;
    const breath = Math.sin(t * 2.3 + c.phSeed) * (0.025 + 0.02 * m);
    chest.scale.set(1 + breath * 0.4, 1 + breath, 1 + breath * 0.85);

    for (const l of legs) {
      const s = Math.sin(ph + l.off);
      const lift = Math.max(0, Math.cos(ph + l.off));
      l.g.rotation.z = s * 0.44 * m;
      l.g.position.y = HIP + lift * 0.12 * m - c.cr * 0.72;
    }

    body.position.y = -c.cr * 0.72 + Math.abs(Math.sin(ph)) * 0.045 * m + breath * 0.3;
    body.rotation.x = Math.sin(ph) * 0.035 * m;

    const awake = 1 - c.cr;
    head.rotation.z =
      lerp(lerp(-0.06, -0.92, c.gr), -0.52, c.cr) +
      c.alert * 0.12 * awake +
      Math.sin(ph * 2) * 0.04 * m +
      Math.sin(t * 2.8 + c.phSeed) * 0.045 * c.gr * awake;
    head.rotation.y =
      (Math.sin(t * 0.55 + c.phSeed) * 0.08 + Math.sin(t * 1.4 + c.phSeed) * 0.12 * c.alert) *
      awake;

    for (let i = 0; i < tail.length; i++) {
      tail[i].rotation.z = -0.055;
      tail[i].rotation.y =
        Math.sin(t * 1.15 - i * 0.58 + ph * 0.5) * (0.07 + 0.065 * m) * awake;
    }
  }

  return { root, anim };
}

// ---------------------------------------------------------------------------
// T. rex: bipedal predator with articulated hindlimbs, jaw, claws, and tail.
// ---------------------------------------------------------------------------
function buildRex() {
  const SKIN = 0x6b5a3e;
  const DARK = 0x4c3f2b;
  const TEETH = 0xf1ead2;
  const root = G();
  const body = G();
  root.add(body);

  const upper = G(0, 3.1, 0);
  body.add(upper);

  const chest = G(1.05, 0.12, 0);
  upper.add(chest);
  chest.add(mk([
    paint(ell(1.05, 0.92, 0.78, 0, 0, 0, 16, 12), SKIN, null, { stripe: 0.35, ridge: 0.12 }),
    paint(ell(0.82, 0.56, 0.46, 0.68, 0.25, 0, 14, 10), SKIN, null, { ridge: 0.12 }),
  ]));

  upper.add(mk([
    paint(ell(1.92, 1.0, 0.82, 0, 0, 0, 18, 14), SKIN, null, { stripe: 0.35, ridge: 0.14 }),
  ]));

  const head = G(2.2, 0.75, 0);
  upper.add(head);

  const headParts = [
    paint(ell(0.82, 0.47, 0.43, 0.6, 0, 0, 16, 12), SKIN, null, { ridge: 0.1 }),
    paint(ell(0.72, 0.31, 0.31, 1.26, -0.04, 0, 14, 10), SKIN, null),
    paint(ell(0.22, 0.11, 0.52, 0.75, 0.39, 0, 10, 8), DARK, DARK),
    paint(ell(0.065, 0.065, 0.065, 0.85, 0.2, 0.35, 8, 6), 0xe8b530, 0xe8b530),
    paint(ell(0.065, 0.065, 0.065, 0.85, 0.2, -0.35, 8, 6), 0xe8b530, 0xe8b530),
  ];
  for (let i = 0; i < 7; i++) {
    const x = 0.52 + i * 0.14;
    const tScale = i === 0 || i === 6 ? 0.78 : 1.05;
    headParts.push(paint(tooth(x, -0.29, 0.26, false, tScale), TEETH, TEETH));
    headParts.push(paint(tooth(x, -0.29, -0.26, false, tScale), TEETH, TEETH));
  }
  head.add(mk(headParts));

  const jaw = G(0.5, -0.22, 0);
  head.add(jaw);
  const jawParts = [paint(ell(0.64, 0.14, 0.27, 0.5, -0.02, 0, 14, 8), SKIN, null)];
  for (let i = 0; i < 6; i++) {
    const x = 0.22 + i * 0.135;
    jawParts.push(paint(tooth(x, 0.1, 0.19, true, 0.92), TEETH, TEETH));
    jawParts.push(paint(tooth(x, 0.1, -0.19, true, 0.92), TEETH, TEETH));
  }
  jaw.add(mk(jawParts));

  const arms = [];
  for (const sz of [1, -1]) {
    const arm = G(1.55, -0.52, sz * 0.52);
    arm.rotation.z = 0.52;
    arm.add(mk([
      paint(leg(0.45, 0.11, 0.075, 8), SKIN, null),
      paint(leg(0.25, 0.07, 0.045, 6), DARK, DARK),
    ]));
    upper.add(arm);
    arms.push(arm);
  }

  const tailRoot = G(-1.82, 0, 0);
  tailRoot.rotation.y = Math.PI;
  upper.add(tailRoot);
  const tail = makeChain(tailRoot, [0, 0, 0], 8, 1.22, 0.66, 0.06, SKIN, { stripe: 0.32 });

  const HIP = 2.75;
  const legs = [
    [1, 0],
    [-1, Math.PI],
  ].map(([sz, off]) => {
    const thigh = G(-0.2, HIP, sz * 0.74);
    thigh.add(mk([paint(leg(1.62, 0.56, 0.33, 12), SKIN, null, { ridge: 0.12 })]));

    const shin = G(0, -1.62, 0);
    shin.add(mk([paint(leg(1.52, 0.31, 0.17, 12), DARK, DARK)]));
    thigh.add(shin);

    const foot = G(0, -1.52, 0);
    const footParts = [paint(ell(0.52, 0.11, 0.31, 0.26, -0.04, 0, 12, 8), DARK, DARK)];
    for (let t = -1; t <= 1; t++) {
      const toe = new THREE.ConeGeometry(0.06, 0.26, 6);
      toe.rotateZ(-Math.PI / 2);
      toe.rotateY(t * 0.22);
      toe.translate(0.76, -0.05, t * 0.12);
      footParts.push(paint(toe, TEETH, TEETH));
    }
    foot.add(mk(footParts));
    shin.add(foot);

    body.add(thigh);
    return { thigh, shin, foot, off };
  });

  function anim(c) {
    const m = c.m;
    const ph = c.phase;
    const t = c.t;
    const breath = Math.sin(t * 2.5 + c.phSeed) * (0.03 + 0.025 * m);
    chest.scale.set(1 + breath * 0.35, 1 + breath, 1 + breath * 0.85);

    for (const l of legs) {
      const s = Math.sin(ph + l.off);
      const lift = Math.max(0, Math.cos(ph + l.off));
      l.thigh.rotation.z = 0.46 + s * 0.44 * m;
      l.shin.rotation.z = -0.92 - lift * 0.58 * m;
      l.foot.rotation.z = -(l.thigh.rotation.z + l.shin.rotation.z);
    }

    body.position.y = -c.cr * 1.92 + Math.abs(Math.sin(ph)) * 0.08 * m + breath * 0.3;
    const awake = 1 - c.cr;

    upper.rotation.z =
      -0.12 - c.ro * 0.14 + Math.sin(ph * 2) * 0.02 * m + breath * 0.25;
    upper.rotation.y = Math.sin(ph) * 0.055 * m;

    for (let i = 0; i < arms.length; i++) {
      arms[i].rotation.z = 0.52 + Math.sin(t * 2.2 + i + c.phSeed) * 0.08 * awake;
    }

    head.rotation.z =
      Math.sin(t * 1.35 + c.phSeed) * 0.055 * awake -
      0.46 * c.cr +
      0.34 * c.ro +
      c.alert * 0.08 * awake;
    head.rotation.y = Math.sin(t * 0.85 + c.phSeed) * 0.11 * awake;
    jaw.rotation.z = -(c.ro * 0.68 + Math.max(0, Math.sin(t * 2.1 + c.phSeed)) * 0.04 * awake);

    for (let i = 0; i < tail.length; i++) {
      const w = i / tail.length;
      tail[i].rotation.z = i === 0 ? 0.1 : -0.02;
      tail[i].rotation.y =
        Math.sin(t * 0.85 - i * 0.52 + ph * 0.5) *
        (0.05 + 0.065 * m + w * 0.045) *
        awake;
    }
  }

  return { root, anim };
}

const WALKERS = [
  {
    name: 'sauropod',
    build: buildSauropod,
    count: 2,
    speed: 1.55,
    turn: 0.36,
    stride: 3.5,
    radius: 7,
    maxSlope: 0.55,
    half: [3.0, 1.2],
    idle: [9, 20],
    roars: false,
  },
  {
    name: 'triceratops',
    build: buildTrike,
    count: 2,
    speed: 2.1,
    turn: 0.62,
    stride: 2.3,
    radius: 4,
    maxSlope: 0.65,
    half: [2.0, 0.9],
    idle: [6, 13],
    roars: false,
  },
  {
    name: 'rex',
    build: buildRex,
    count: 1,
    speed: 3.35,
    turn: 0.58,
    stride: 3.7,
    radius: 5,
    maxSlope: 0.6,
    half: [2.2, 0.8],
    idle: [5, 11],
    roars: true,
  },
];

function valid(x, z, sp) {
  if (Math.hypot(x - CENTER.x, z - CENTER.z) > ROAM) return false;
  if (Math.abs(x - riverX(z)) < 11 + sp.radius) return false;
  if (Math.hypot(x - SWAMP.x, z - SWAMP.z) < 19 + sp.radius) return false;
  const h = height(x, z);
  if (h < 0.5 || h > MAX_H) return false;
  const gx = (height(x + 2, z) - height(x - 2, z)) / 4;
  const gz = (height(x, z + 2) - height(x, z - 2)) / 4;
  return Math.hypot(gx, gz) <= sp.maxSlope;
}

// ---------------------------------------------------------------------------
// Pterosaur: arched wing membrane, wingtip flex, banking turns, ground landing.
// ---------------------------------------------------------------------------
const LEG = 0.95;

function wingGeometry(s, pts, cols, strip) {
  const pos = [];
  const col = [];
  const uvs = [];

  const tri = (a, b, c, ca, cb, cc, ua, ub, uc) => {
    for (const [p, cl, uv] of [
      [a, ca, ua],
      [b, cb, ub],
      [c, cc, uc],
    ]) {
      pos.push(p[0], p[1], p[2] * s);
      col.push(cl.r, cl.g, cl.b);
      uvs.push(uv[0], uv[1]);
    }
  };

  const [A, B, C, D] = pts;
  const [cA, cB, cC, cD] = cols;
  tri(A, B, C, cA, cB, cC, [0, 1], [1, 1], [1, 0]);
  tri(A, C, D, cA, cC, cD, [0, 1], [1, 0], [0, 0]);

  const dark = new THREE.Color(0x4e3222);
  const A2 = [A[0] - 0.14, A[1] + 0.015, A[2]];
  const B2 = [B[0] - 0.14, B[1] + 0.015, B[2]];
  if (strip) {
    tri(A, B, B2, dark, dark, dark, [0, 1], [1, 1], [1, 0.85]);
    tri(A, B2, A2, dark, dark, dark, [0, 1], [1, 0.85], [0, 0.85]);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

function buildPtero() {
  const SKIN = 0xb0703f;
  const BELLY = 0xe2c79a;
  const mA = new THREE.Color(0xb5835a);
  const mB = new THREE.Color(0x8a5a3c);
  const root = G();

  const beak = cone(0.105, 1.35, 10);
  beak.translate(2.0, 0.3, 0);

  const crest = ell(0.46, 0.26, 0.04, 0, 0, 0, 12, 8);
  crest.rotateZ(0.52);
  crest.translate(1.55, 0.62, 0);

  const neck = seg(0.82, 0.17, 0.12, 10);
  neck.rotateZ(0.35);
  neck.translate(0.7, 0.05, 0);

  const tail = cone(0.09, 0.82, 8);
  tail.rotateY(Math.PI);
  tail.translate(-0.75, 0, 0);

  root.add(
    mk([
      paint(ell(0.86, 0.28, 0.28, 0, 0, 0, 16, 12), SKIN, BELLY, { ridge: 0.1 }),
      paint(neck, SKIN, BELLY),
      paint(ell(0.52, 0.16, 0.14, 1.75, 0.33, 0, 12, 8), SKIN, BELLY),
      paint(beak, 0xcdb98c, 0xbfa97a),
      paint(crest, 0xc8553a, 0x9e3f29),
      paint(tail, SKIN, BELLY),
      paint(ell(0.045, 0.045, 0.045, 1.85, 0.4, 0.12, 8, 6), 0x141414, 0x141414),
      paint(ell(0.045, 0.045, 0.045, 1.85, 0.4, -0.12, 8, 6), 0x141414, 0x141414),
    ])
  );

  const legsG = [];
  for (const sz of [1, -1]) {
    const lg = G(0.15, -0.18, sz * 0.17);
    const foot = ell(0.18, 0.04, 0.09, 0.1, -LEG, 0, 8, 6);
    lg.add(
      mk([paint(leg(LEG - 0.15, 0.06, 0.035, 8), SKIN, SKIN), paint(foot, 0x4a4033, 0x3a3228)])
    );
    root.add(lg);
    legsG.push(lg);
  }

  const wings = [];
  for (const s of [1, -1]) {
    const inner = G(0.25, 0.05, s * 0.2);
    inner.add(
      new THREE.Mesh(
        wingGeometry(
          s,
          [
            [0.2, 0.03, 0],
            [-0.1, 0.06, 2.0],
            [-0.45, -0.02, 2.0],
            [-1.0, -0.02, 0],
          ],
          [mA, mB, mB, mA],
          true
        ),
        matWing
      )
    );

    const outer = G(-0.1, 0.04, s * 2.0);
    outer.add(
      new THREE.Mesh(
        wingGeometry(
          s,
          [
            [0, 0.02, 0],
            [-0.6, 0.05, 2.1],
            [-1.2, -0.03, 2.1],
            [-0.35, -0.02, 0],
          ],
          [mB, mB, mB, mB],
          true
        ),
        matWing
      )
    );

    inner.add(outer);
    root.add(inner);
    for (const m of [inner.children[0], outer.children[0]]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    wings.push({ s, inner, outer });
  }

  return { root, wings, legsG };
}

// ---------------------------------------------------------------------------
export function createDinosaurs(scene) {
  const group = new THREE.Group();
  scene.add(group);

  const walkers = [];
  const fliers = [];
  const events = {
    roars: [], // { name, x, y, z, intensity }
  };

  function spawnPoint(sp, apart) {
    for (let k = 0; k < 800; k++) {
      const x = CENTER.x + rand(-ROAM, ROAM);
      const z = CENTER.z + rand(-ROAM, ROAM);
      if (!valid(x, z, sp)) continue;
      if (walkers.some((o) => Math.hypot(o.x - x, o.z - z) < apart)) continue;
      return { x, z };
    }
    return null;
  }

  function groundPose(c) {
    const sp = c.sp;
    const co = Math.cos(c.theta);
    const si = Math.sin(c.theta);
    const [hl, hw] = sp.half;
    const hF = height(c.x + co * hl, c.z + si * hl);
    const hB = height(c.x - co * hl, c.z - si * hl);
    const hR = height(c.x - si * hw, c.z + co * hw);
    const hL = height(c.x + si * hw, c.z - co * hw);
    return {
      y: (hF + hB + hR + hL) / 4 - 0.03,
      pitch: clamp(Math.atan2(hF - hB, 2 * hl), -0.5, 0.5),
      roll: clamp(-Math.atan2(hR - hL, 2 * hw), -0.4, 0.4),
    };
  }

  function pickTarget(c) {
    const sp = c.sp;
    for (let k = 0; k < 40; k++) {
      const a = rand(0, TAU);
      const d = rand(25, 90);
      const tx = c.x + Math.cos(a) * d;
      const tz = c.z + Math.sin(a) * d;
      if (!valid(tx, tz, sp)) continue;
      let ok = true;
      for (let s = 1; s <= 12 && ok; s++) {
        const f = s / 12;
        ok = valid(c.x + (tx - c.x) * f, c.z + (tz - c.z) * f, sp);
      }
      if (!ok) continue;
      c.tx = tx;
      c.tz = tz;
      c.walkT = (d / sp.speed) * 2.5 + 10;
      return true;
    }
    return false;
  }

  function beginIdle(c, t) {
    const sp = c.sp;
    c.mode = 'idle';
    c.idleT = t ?? rand(sp.idle[0], sp.idle[1]);
    c.idleClock = 0;
    c.roarFired = false;
    c.roarAt = sp.roars && Math.random() < 0.65 ? rand(1.4, 4.8) : 999;
  }

  for (const sp of WALKERS) {
    for (let n = 0; n < sp.count; n++) {
      const at = spawnPoint(sp, 30);
      if (!at) continue;
      const rig = sp.build();
      group.add(rig.root);
      rig.root.rotation.order = 'YZX';
      const c = {
        sp,
        rig,
        root: rig.root,
        x: at.x,
        z: at.z,
        y: 0,
        theta: rand(0, TAU),
        speed: 0,
        pitch: 0,
        roll: 0,
        mode: 'idle',
        tx: at.x,
        tz: at.z,
        idleT: rand(1, 6),
        idleClock: 0,
        roarAt: 999,
        roarFired: false,
        walkT: 0,
        stuck: 0,
        phase: rand(0, TAU),
        m: 0,
        gr: 0,
        cr: 0,
        ro: 0,
        alert: 0,
        t: rand(0, 50),
        phSeed: rand(0, TAU),
        sv: rand(0.88, 1.08),
      };
      const pose = groundPose(c);
      c.y = pose.y;
      walkers.push(c);
    }
  }

  function stepWalker(c, dt, env) {
    const sp = c.sp;
    c.t += dt;
    const sleepy = env.light < 0.28;

    // Proximity threat / social awareness
    let threat = 0;
    let threatDx = 0;
    let threatDz = 0;
    for (const o of walkers) {
      if (o === c) continue;
      const dx = c.x - o.x;
      const dz = c.z - o.z;
      const d = Math.hypot(dx, dz);
      if (sp.name !== 'rex' && o.sp.name === 'rex' && d < 36) {
        const lvl = clamp(1 - d / 36, 0, 1);
        if (lvl > threat) {
          threat = lvl;
          threatDx = dx;
          threatDz = dz;
        }
      } else if (d < 16) {
        threat = Math.max(threat, (1 - d / 16) * 0.25);
      }
    }

    const alertTarget = sleepy
      ? 0
      : clamp(threat + (env.storm ? 0.55 : env.rain * 0.25), 0, 1);
    c.alert = damp(c.alert, alertTarget, 3.2, dt);

    // ---- decide what to do --------------------------------------------------
    if (c.mode === 'walk') {
      c.walkT -= dt;
      const dist = Math.hypot(c.tx - c.x, c.tz - c.z);
      if (sleepy || env.storm) beginIdle(c, 3);
      else if (dist < 4 + sp.radius * 0.3 || c.walkT <= 0) beginIdle(c);
    } else {
      c.idleT -= dt;
      c.idleClock += dt;
      if (sleepy) {
        c.idleT = Math.max(c.idleT, 1);
      } else if (sp.name !== 'rex' && threat > 0.65 && !env.storm && Math.random() < dt * 0.6) {
        // Herbivore steps away cautiously if a T. rex gets close
        const fleeAngle = Math.atan2(threatDz, threatDx);
        const fx = c.x + Math.cos(fleeAngle) * 24;
        const fz = c.z + Math.sin(fleeAngle) * 24;
        if (valid(fx, fz, sp)) {
          c.tx = fx;
          c.tz = fz;
          c.walkT = 14;
          c.mode = 'walk';
        }
      } else if (c.idleT <= 0) {
        if (!env.storm && pickTarget(c)) c.mode = 'walk';
        else c.idleT = rand(2, 5);
      }
    }

    const asleep = sleepy && c.mode === 'idle' && c.speed < 0.2 && threat < 0.2;
    const grazeTarget = c.mode === 'idle' && c.alert < 0.45 && !asleep ? 1 : 0;
    c.gr = damp(c.gr, grazeTarget, 2.2, dt);
    c.cr = damp(c.cr, asleep ? 1 : 0, asleep ? 1.4 : 2.2, dt);

    const roarActive =
      c.mode === 'idle' &&
      !asleep &&
      c.idleClock > c.roarAt &&
      c.idleClock < c.roarAt + 2.4;
    if (roarActive && !c.roarFired) {
      c.roarFired = true;
      events.roars.push({ name: sp.name, x: c.x, y: c.y + 3.8, z: c.z, intensity: 1 });
    }
    c.ro = damp(c.ro, roarActive ? 1 : 0, roarActive ? 9 : 5, dt);

    // ---- steering -----------------------------------------------------------
    let targetSpeed = 0;
    if (c.mode === 'walk') {
      const want = Math.atan2(c.tz - c.z, c.tx - c.x);
      const diff = wrapPi(want - c.theta);
      const maxTurn = sp.turn * (1 + c.alert * 0.25) * dt;
      c.theta += clamp(diff, -maxTurn, maxTurn);

      const weatherFactor = env.cold * (1 - env.rain * 0.18 - env.gust * 0.12);
      const urgency = sp.name !== 'rex' && threat > 0.5 ? 1.2 : 1.0;
      targetSpeed =
        sp.speed *
        c.sv *
        weatherFactor *
        urgency *
        (1 - 0.65 * Math.min(1, Math.abs(diff) / 1.2));

      // Keep clear of other walkers
      for (const o of walkers) {
        if (o === c) continue;
        const dx = c.x - o.x;
        const dz = c.z - o.z;
        const d = Math.hypot(dx, dz);
        const lim = sp.radius + o.sp.radius + 10;
        if (d < lim && d > 0.01) {
          const away = wrapPi(Math.atan2(dz, dx) - c.theta);
          c.theta += clamp(away, -maxTurn * 1.5, maxTurn * 1.5) * (1 - d / lim);
          if (d < lim * 0.6) targetSpeed *= 0.65;
        }
      }

      // Look ahead for terrain obstacles
      const co = Math.cos(c.theta);
      const si = Math.sin(c.theta);
      const far = 6 + c.speed * 2.5;
      if (!valid(c.x + co * far, c.z + si * far, sp)) {
        if (!pickTarget(c)) beginIdle(c, rand(2, 4));
      }
      if (!valid(c.x + co * 2, c.z + si * 2, sp)) targetSpeed = 0;

      c.stuck = c.speed < 0.15 ? c.stuck + dt : 0;
      if (c.stuck > 5) {
        c.stuck = 0;
        if (!pickTarget(c)) beginIdle(c, rand(2, 4));
      }
    }

    c.speed = damp(c.speed, targetSpeed, targetSpeed > c.speed ? 2.4 : 4.2, dt);
    const nx = c.x + Math.cos(c.theta) * c.speed * dt;
    const nz = c.z + Math.sin(c.theta) * c.speed * dt;
    if (c.speed > 0.001) {
      if (valid(nx, nz, sp)) {
        c.x = nx;
        c.z = nz;
      } else {
        c.speed = 0;
      }
    }

    c.phase = (c.phase + (c.speed / sp.stride) * dt * TAU) % TAU;
    c.m = Math.min(1, c.speed / sp.speed);

    // ---- sit on ground, tilt with slope -------------------------------------
    const pose = groundPose(c);
    c.y = damp(c.y, pose.y, 10, dt);
    c.pitch = damp(c.pitch, pose.pitch, 8, dt);
    c.roll = damp(c.roll, pose.roll, 8, dt);

    c.root.position.set(c.x, c.y, c.z);
    c.root.rotation.set(c.roll, -c.theta, c.pitch, 'YZX');
    c.rig.anim(c);
  }

  // ---- pterosaurs ---------------------------------------------------------
  const fly = { speed: [9.5, 12.5], agl: [28, 56], turn: 0.45, rate: 1.35 };

  function pickFlightTarget(p) {
    const a = rand(0, TAU);
    const d = rand(0.3, 1) * ROAM * 1.6;
    p.tx = CENTER.x + Math.cos(a) * d;
    p.tz = CENTER.z + Math.sin(a) * d;
    p.timer = rand(18, 38);
    p.agl = rand(fly.agl[0], fly.agl[1]);
  }

  function pickPerch(p) {
    let best = null;
    let bestScore = -Infinity;
    for (let k = 0; k < 80; k++) {
      const x = CENTER.x + rand(-ROAM, ROAM);
      const z = CENTER.z + rand(-ROAM, ROAM);
      const h = height(x, z);
      if (h < 4 || h > 22) continue;
      if (Math.abs(x - riverX(z)) < 20) continue;
      if (Math.hypot(x - SWAMP.x, z - SWAMP.z) < 32) continue;
      const gx = (height(x + 2, z) - height(x - 2, z)) / 4;
      const gz = (height(x, z + 2) - height(x, z - 2)) / 4;
      if (Math.hypot(gx, gz) > 0.3) continue;
      if (
        fliers.some(
          (o) => o !== p && o.perch && Math.hypot(o.perch.x - x, o.perch.z - z) < 14
        )
      ) {
        continue;
      }
      const score = h + rand(0, 6);
      if (score > bestScore) {
        bestScore = score;
        best = { x, z };
      }
    }
    p.perch = best ?? { x: p.x, z: p.z };
  }

  for (let n = 0; n < PTERO_COUNT; n++) {
    const rig = buildPtero();
    group.add(rig.root);
    rig.root.rotation.order = 'YZX';
    const x = CENTER.x + rand(-60, 60);
    const z = CENTER.z + rand(-60, 60);
    const p = {
      rig,
      x,
      z,
      theta: rand(0, TAU),
      speed: rand(fly.speed[0], fly.speed[1]),
      y: height(x, z) + rand(30, 45),
      vy: 0,
      pitch: 0,
      bank: 0,
      omega: 0,
      phase: rand(0, TAU),
      amp: 0.05,
      fold: 0,
      tuck: 1,
      flapping: false,
      ft: rand(1, 4),
      mode: 'fly',
      intent: 'fly',
      flipT: null,
      tx: x,
      tz: z,
      timer: 0,
      agl: 35,
      dir: Math.random() < 0.5 ? 1 : -1,
      ph: rand(0, TAU),
      sv: rand(0.92, 1.08),
      perch: null,
    };
    pickFlightTarget(p);
    fliers.push(p);
  }

  let clock = 0;

  function stepFlier(p, dt, env) {
    const wings = p.rig.wings;

    const wantPerch = env.light < 0.25 || env.storm;
    const perching = p.intent === 'perch';
    if (wantPerch !== perching) {
      if (p.flipT === null) p.flipT = rand(0, 8);
      p.flipT -= dt;
      if (p.flipT <= 0) {
        p.intent = wantPerch ? 'perch' : 'fly';
        p.flipT = null;
      }
    } else {
      p.flipT = null;
    }

    if (p.intent === 'perch' && p.mode !== 'land' && p.mode !== 'perch') {
      if (!p.perch) pickPerch(p);
      p.mode = 'land';
    } else if (p.intent === 'fly' && (p.mode === 'land' || p.mode === 'perch')) {
      p.mode = 'fly';
      p.perch = null;
      pickFlightTarget(p);
    }

    const tx = p.mode === 'land' ? p.perch.x : p.tx;
    const tz = p.mode === 'land' ? p.perch.z : p.tz;
    const dx = tx - p.x;
    const dz = tz - p.z;
    const dist = Math.hypot(dx, dz);

    let omegaT = 0;
    if (p.mode === 'circle') {
      omegaT = p.dir * fly.turn * (1 + env.gust * 0.2);
      p.theta += omegaT * dt;
      p.timer -= dt;
      if (p.timer <= 0) {
        p.mode = 'fly';
        pickFlightTarget(p);
      }
    } else if (p.mode !== 'perch') {
      const diff = wrapPi(Math.atan2(dz, dx) - p.theta);
      let rate = fly.turn;
      if (p.mode === 'land') rate *= 1.45 + clamp((15 - dist) / 5, 0, 3);
      const stepTurn = rate * dt;
      p.theta += clamp(diff, -stepTurn, stepTurn);
      omegaT = clamp(diff * 3.2, -rate, rate);
      p.timer -= dt;
      if (p.mode === 'fly' && (dist < 30 || p.timer <= 0)) {
        if (Math.random() < 0.45) {
          p.mode = 'circle';
          p.timer = rand(14, 26);
          p.dir = Math.random() < 0.5 ? 1 : -1;
          p.agl = rand(fly.agl[0], fly.agl[1]);
        } else {
          pickFlightTarget(p);
        }
      }
      if (p.mode === 'land' && dist < 2.5) p.mode = 'perch';
    }

    if (p.mode === 'fly' || p.mode === 'circle') {
      const rx = p.x - CENTER.x;
      const rz = p.z - CENTER.z;
      if (Math.hypot(rx, rz) > ROAM * 1.8) {
        const diff = wrapPi(Math.atan2(-rz, -rx) - p.theta);
        const stepTurn = fly.turn * 1.5 * dt;
        p.theta += clamp(diff, -stepTurn, stepTurn);
      }
    }
    p.omega = damp(p.omega, omegaT, 4.5, dt);

    const cruise = (fly.speed[0] + fly.speed[1]) * 0.5;
    let speedT = cruise * p.sv * (1 + env.gust * 0.15);
    if (p.mode === 'circle') speedT *= 0.86;
    if (p.mode === 'land') speedT = clamp(dist * 0.3, 1.8, speedT);
    if (p.mode === 'perch') speedT = 0;
    p.speed = damp(p.speed, speedT, 2.5, dt);

    const w = state.wind;
    const wmag = Math.min((w?.speed ?? 0) * 0.06, 3.6) * (p.mode === 'perch' ? 0 : 1);
    const windX = Math.sin(w?.direction ?? 0) * wmag;
    const windZ = Math.cos(w?.direction ?? 0) * wmag;
    const co = Math.cos(p.theta);
    const si = Math.sin(p.theta);
    p.x += (co * p.speed + windX) * dt;
    p.z += (si * p.speed + windZ) * dt;

    const hs = Math.max(p.speed, 0.1);
    let targetY;
    if (p.mode === 'perch') {
      p.x = damp(p.x, p.perch.x, 3, dt);
      p.z = damp(p.z, p.perch.z, 3, dt);
      targetY = height(p.x, p.z) + LEG * 0.92;
      p.y = damp(p.y, targetY, 6, dt);
      p.vy = 0;
    } else {
      const look = p.speed * 1.4;
      let ground = Math.max(
        height(p.x, p.z),
        height(p.x + co * look, p.z + si * look)
      );
      const thermalLift = p.mode === 'circle' ? Math.sin(clock * 0.8 + p.ph) * 3.5 : 0;
      let agl = p.agl + Math.sin(clock * 0.5 + p.ph) * 2.2 + thermalLift;
      if (p.mode === 'land') {
        agl = Math.min(agl, Math.max(LEG * 0.92, dist * 0.22));
        if (dist < 12) ground = height(p.x, p.z);
      }
      targetY = ground + agl;
      const vyT = clamp((targetY - p.y) * 0.95, -hs * 0.42, hs * 0.52);
      p.vy = damp(p.vy, vyT, 4, dt);
      p.y += p.vy * dt;
      const floor = height(p.x, p.z) + LEG * 0.9;
      if (p.y < floor) p.y = floor;
    }

    const nearGround = p.mode === 'land' && dist < 25;
    p.ft -= dt;
    if (p.ft <= 0) {
      p.flapping = !p.flapping;
      p.ft = p.flapping ? rand(2, 4) : rand(5, 12);
    }

    const flap =
      p.mode !== 'perch' &&
      (p.flapping || nearGround || p.vy > p.speed * 0.2 || env.gust > 0.65);
    const ampT = p.mode === 'perch' ? 0 : flap ? 1 : 0.06;
    p.amp = damp(p.amp, ampT, flap ? 7 : 3, dt);
    p.fold = damp(p.fold, p.mode === 'perch' ? 1 : 0, 2.5, dt);
    p.phase = (p.phase + fly.rate * (0.35 + 0.65 * p.amp) * dt * TAU) % TAU;

    const tuckT = p.mode === 'perch' || (p.mode === 'land' && dist < 14) ? 0 : 1;
    p.tuck = damp(p.tuck, tuckT, 3.5, dt);

    const stroke = Math.sin(p.phase) * p.amp;
    const lag = Math.sin(p.phase - 1.15) * p.amp;
    const bankAssist = p.bank * 0.22;

    for (const wg of wings) {
      const turnOffset = wg.s * bankAssist;
      wg.inner.rotation.x =
        -wg.s * (stroke * 0.72 + 0.1 * (1 - p.amp)) +
        wg.s * 0.5 * p.fold +
        turnOffset;
      wg.inner.rotation.y = -wg.s * p.fold * 1.22;
      wg.outer.rotation.x =
        -wg.s * (lag * 0.58 - 0.06 * (1 - p.amp)) + turnOffset * 0.6;
      wg.outer.rotation.y = -wg.s * p.fold * 0.58;
    }

    for (const lg of p.rig.legsG) {
      lg.rotation.z = -1.3 * p.tuck + 0.12 * (1 - p.tuck);
    }

    const pitchT =
      p.mode === 'perch'
        ? 0.2
        : nearGround
        ? 0.16
        : clamp(Math.atan2(p.vy, hs), -0.5, 0.5);
    p.pitch = damp(p.pitch, pitchT, 6, dt);

    const bankT =
      p.mode === 'perch'
        ? 0
        : clamp(Math.atan((p.omega * hs) / 7.5) + env.gust * 0.08 * Math.sin(clock * 3 + p.ph), -0.85, 0.85);
    p.bank = damp(p.bank, bankT, 6, dt);

    const bob = Math.sin(p.phase) * 0.13 * p.amp;
    p.rig.root.position.set(p.x, p.y + bob, p.z);
    p.rig.root.rotation.set(p.bank, -p.theta, p.pitch, 'YZX');
  }

  // ---- main update --------------------------------------------------------
  function update(dt) {
    dt = Math.min(dt, 0.05);
    clock += dt;
    events.roars.length = 0;

    const light = daylight(state.hour);
    const rain = clamp(state.rain ?? 0, 0, 1);
    const windSpeed = state.wind?.speed ?? 0;
    const gust = clamp(windSpeed / 14, 0, 1);

    const env = {
      light,
      rain,
      gust,
      storm: rain > 0.6 && windSpeed > 8,
      cold: (state.temperature ?? 10) < 0 ? 0.75 : 1,
    };

    const snow = smooth(0, 1.2, state.snowDepth ?? 0);
    const frost = snow * 0.2 * (0.25 + 0.75 * light);
    matSolid.emissive.setRGB(0.8, 0.85, 0.9).multiplyScalar(frost);
    matWing.emissive.copy(matSolid.emissive);

    for (const c of walkers) stepWalker(c, dt, env);
    for (const p of fliers) stepFlier(p, dt, env);
  }

  const api = { group, walkers, fliers, events, update };
  update(0.016);
  return api;
}