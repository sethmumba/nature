import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { height, riverX } from './terrain.js';
import { state } from './state.js';
import { daylight } from './birdlife.js';

// ---- Dinosaurs ---------------------------------------------------------------
// Walkers: 2 long-necked sauropods, 2 triceratops, 1 T. rex.
// Flyers:  3 pterosaurs (technically not dinosaurs).
//
// Walkers follow the terrain (they tilt with the slope), never enter the river,
// the swamp, steep ground or the high hills, graze / pause between walks, lie
// down at night and stand still in storms. Pterosaurs glide, flap, circle on
// thermals, and land on high ground at night and in storms.
// Everything is built from code, so no model files are needed.
//
// Tuning knobs: ROAM (how far they wander), the WALKERS table (speed, count,
// size) and PTERO (count is PTERO_COUNT).

const CENTER = { x: 0, z: -20 }; // middle of the area walkers roam
const ROAM = 105;                // roam radius for walkers
const SWAMP = { x: 34, z: -40 }; // must match terrain.js / water.js
const MAX_H = 22;                // walkers stay below this ground height
const PTERO_COUNT = 3;

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrapPi = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const hash = (n) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };

// ---------------------------------------------------------------------------
// Shared materials. One for solid parts, one (double sided) for wing membranes.
// ---------------------------------------------------------------------------
const matSolid = new THREE.MeshStandardMaterial({
  vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0,
});
const matWing = new THREE.MeshStandardMaterial({
  vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide,
});

// ---------------------------------------------------------------------------
// Geometry helpers. Local frame everywhere: +X forward, +Y up, +Z right.
// ---------------------------------------------------------------------------
const SANDY = new THREE.Color(0xe0d4b4);

function paint(geo, top, belly, opt = {}) {
  const { stripe = 0, speckle = 0.05 } = opt;
  if (geo.index) geo = geo.toNonIndexed();
  geo.deleteAttribute('uv');
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const p = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const cTop = new THREE.Color(top);
  const cBelly = belly == null ? cTop.clone().lerp(SANDY, 0.45) : new THREE.Color(belly);
  const c = new THREE.Color();
  const arr = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const ny = nrm.getY(i);
    c.copy(cBelly).lerp(cTop, smooth(-0.45, 0.45, ny));
    let k = 1 + (hash(i * 1.7 + p.getX(i) * 3.1) - 0.5) * 2 * speckle;
    if (stripe > 0) k *= 1 - stripe * smooth(0.1, 0.6, ny) * Math.max(0, Math.sin(p.getX(i) * 2.4));
    arr[i * 3] = c.r * k;
    arr[i * 3 + 1] = c.g * k;
    arr[i * 3 + 2] = c.b * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// ellipsoid with radii and centre
function ell(rx, ry, rz, x = 0, y = 0, z = 0, w = 12, h = 9) {
  const g = new THREE.SphereGeometry(1, w, h);
  g.scale(rx, ry, rz);
  g.translate(x, y, z);
  return g;
}
// tapered tube along +X, r0 at the near end, r1 at the far end
function seg(len, r0, r1, sides = 8) {
  const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1);
  g.rotateZ(-Math.PI / 2);
  g.translate(len / 2, 0, 0);
  return g;
}
// tapered tube hanging down from the origin
function leg(len, rTop, rBot, sides = 8) {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, sides, 1);
  g.translate(0, -len / 2, 0);
  return g;
}
// cone along +X, base at the origin
function cone(r, len, sides = 6) {
  const g = new THREE.ConeGeometry(r, len, sides);
  g.rotateZ(-Math.PI / 2);
  g.translate(len / 2, 0, 0);
  return g;
}
function horn(x, y, z, len, r, pitch, yaw) {
  const g = cone(r, len, 6);
  g.rotateZ(pitch);
  g.rotateY(yaw);
  g.translate(x, y, z);
  return g;
}
function tooth(x, y, z, up) {
  const g = new THREE.ConeGeometry(0.04, 0.2, 5);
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
  const geo = geos.length > 1 ? mergeGeometries(geos) : geos[0];
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// a chain of pivots, each child of the previous one (necks and tails)
function makeChain(parent, at, n, len, r0, r1, color, opt = {}) {
  const segs = [];
  let prev = parent;
  for (let i = 0; i < n; i++) {
    const g = i === 0 ? G(at[0], at[1], at[2]) : G(len, 0, 0);
    const ra = lerp(r0, r1, i / n);
    const rb = lerp(r0, r1, (i + 1) / n);
    g.add(mk([paint(seg(len, ra, rb, 8), color, opt.belly, opt)]));
    prev.add(g);
    segs.push(g);
    prev = g;
  }
  return segs;
}

function quadLeg(parent, x, y, z, len, rTop, rBot, color, footR) {
  const g = G(x, y, z);
  const foot = new THREE.CylinderGeometry(footR, footR * 1.06, 0.24, 8);
  foot.translate(0, -len + 0.05, 0);
  g.add(mk([paint(leg(len, rTop, rBot), color, color), paint(foot, 0x4a4033, 0x4a4033)]));
  parent.add(g);
  return g;
}

// ---------------------------------------------------------------------------
// Sauropod: huge, slow, long neck that lowers to graze.
// ---------------------------------------------------------------------------
function buildSauropod() {
  const SKIN = 0x6c8b59;
  const DARK = 0x4f6b43;
  const root = G();
  const body = G();
  root.add(body);

  body.add(mk([
    paint(ell(3.3, 1.6, 1.4, 0, 3.5, 0, 16, 12), SKIN, null, { stripe: 0.35 }),
    paint(ell(1.7, 1.4, 1.25, 1.9, 3.7, 0), SKIN, null, { stripe: 0.35 }),
    paint(ell(1.8, 1.35, 1.2, -2.0, 3.45, 0), SKIN, null, { stripe: 0.35 }),
  ]));

  const HIP = 3.0;
  const legs = [[1.9, 1, 0], [1.9, -1, Math.PI], [-1.9, 1, Math.PI], [-1.9, -1, 0]].map(
    ([x, sz, off]) => ({ g: quadLeg(body, x, HIP, sz, 2.9, 0.52, 0.38, DARK, 0.55), off })
  );

  const NECK_N = 6;
  const NL = 1.45;
  const neckRoot = G(2.9, 4.0, 0);
  body.add(neckRoot);
  const neck = makeChain(neckRoot, [0, 0, 0], NECK_N, NL, 0.62, 0.24, SKIN, { stripe: 0.3 });

  const head = G(NL, 0, 0);
  neck[NECK_N - 1].add(head);
  head.add(mk([
    paint(ell(0.62, 0.3, 0.27, 0.45, 0, 0), SKIN, null),
    paint(ell(0.35, 0.2, 0.2, 0.95, -0.04, 0), SKIN, null),
    paint(ell(0.07, 0.07, 0.07, 0.5, 0.12, 0.22, 6, 4), 0x111111, 0x111111),
    paint(ell(0.07, 0.07, 0.07, 0.5, 0.12, -0.22, 6, 4), 0x111111, 0x111111),
  ]));

  const tailRoot = G(-3.2, 3.4, 0);
  tailRoot.rotation.y = Math.PI; // chain runs backwards
  body.add(tailRoot);
  const tail = makeChain(tailRoot, [0, 0, 0], 7, 1.5, 0.78, 0.08, SKIN);

  // relative bend of each neck segment (radians, positive = up)
  const STAND = [0.75, -0.12, -0.1, -0.05, -0.05, -0.25];
  const GRAZE = [0.1, -0.2, -0.25, -0.25, -0.1, -0.2];
  const SLEEP = [0.1, -0.25, -0.25, -0.25, -0.2, -0.25];

  function anim(c) {
    const m = c.m, ph = c.phase, t = c.t;
    for (const l of legs) {
      const s = Math.sin(ph + l.off);
      l.g.rotation.z = s * 0.32 * m;
      l.g.position.y = HIP + Math.max(0, Math.cos(ph + l.off)) * 0.12 * m;
    }
    body.position.y = -c.cr * 1.6 + Math.sin(ph * 2) * 0.04 * m;
    const awake = 1 - c.cr;
    for (let i = 0; i < NECK_N; i++) {
      const base = lerp(lerp(STAND[i], GRAZE[i], c.gr), SLEEP[i], c.cr);
      neck[i].rotation.z = base + Math.sin(ph * 2 + i * 0.5) * 0.03 * m;
      neck[i].rotation.y = c.cr * 0.25 + Math.sin(t * 0.4 + i * 0.6) * 0.04 * awake;
    }
    head.rotation.z = lerp(lerp(-0.15, -0.5, c.gr), -0.3, c.cr);
    for (let i = 0; i < tail.length; i++) {
      tail[i].rotation.z = i === 0 ? -0.08 : -0.06;
      tail[i].rotation.y = Math.sin(t * 0.9 - i * 0.55 + ph * 0.5) * (0.07 + 0.05 * m) * awake;
    }
  }
  return { root, anim };
}

// ---------------------------------------------------------------------------
// Triceratops: heavy quadruped with frill and three horns.
// ---------------------------------------------------------------------------
function buildTrike() {
  const SKIN = 0x8a7655;
  const DARK = 0x6d5c41;
  const root = G();
  const body = G();
  root.add(body);

  body.add(mk([
    paint(ell(2.2, 1.15, 1.1, 0, 2.0, 0, 14, 10), SKIN, null, { stripe: 0.3 }),
    paint(ell(1.3, 1.0, 0.95, -1.5, 1.95, 0), SKIN, null, { stripe: 0.3 }),
    paint(ell(1.2, 1.05, 1.0, 1.4, 2.05, 0), SKIN, null, { stripe: 0.3 }),
  ]));

  const HIP = 1.6;
  const legs = [[1.45, 1, 0], [1.45, -1, Math.PI], [-1.45, 1, Math.PI], [-1.45, -1, 0]].map(
    ([x, sz, off]) => ({ g: quadLeg(body, x, HIP, sz * 0.85, 1.65, 0.38, 0.3, DARK, 0.4), off })
  );

  const head = G(2.2, 2.0, 0);
  body.add(head);
  const frill = ell(0.1, 1.05, 1.2, 0, 0, 0, 14, 8);
  frill.rotateZ(0.5);
  frill.translate(-0.15, 0.55, 0);
  const hornCol = 0xeee6cf;
  head.add(mk([
    paint(ell(0.9, 0.62, 0.55, 0.8, 0, 0), SKIN, null),
    paint(ell(0.5, 0.3, 0.28, 1.55, -0.18, 0), 0xcdbd8e, 0xcdbd8e),
    paint(frill, 0xa05a3a, 0x8a4a30),
    paint(horn(1.0, 0.5, 0.38, 1.5, 0.13, 0.28, -0.12), hornCol, hornCol),
    paint(horn(1.0, 0.5, -0.38, 1.5, 0.13, 0.28, 0.12), hornCol, hornCol),
    paint(horn(1.55, 0.3, 0, 0.55, 0.12, 0.7, 0), hornCol, hornCol),
    paint(ell(0.07, 0.07, 0.07, 0.95, 0.2, 0.5, 6, 4), 0x111111, 0x111111),
    paint(ell(0.07, 0.07, 0.07, 0.95, 0.2, -0.5, 6, 4), 0x111111, 0x111111),
  ]));

  const tailRoot = G(-2.3, 1.95, 0);
  tailRoot.rotation.y = Math.PI;
  body.add(tailRoot);
  const tail = makeChain(tailRoot, [0, 0, 0], 4, 1.1, 0.55, 0.07, SKIN);

  function anim(c) {
    const m = c.m, ph = c.phase, t = c.t;
    for (const l of legs) {
      const s = Math.sin(ph + l.off);
      l.g.rotation.z = s * 0.45 * m;
      l.g.position.y = HIP + Math.max(0, Math.cos(ph + l.off)) * 0.1 * m;
    }
    body.position.y = -c.cr * 0.75 + Math.sin(ph * 2) * 0.04 * m;
    const awake = 1 - c.cr;
    head.rotation.z = lerp(lerp(-0.05, -0.9, c.gr), -0.5, c.cr) + Math.sin(ph) * 0.04 * m;
    head.rotation.y = Math.sin(t * 0.5) * 0.06 * awake;
    for (let i = 0; i < tail.length; i++) {
      tail[i].rotation.z = -0.05;
      tail[i].rotation.y = Math.sin(t * 1.1 - i * 0.6 + ph * 0.5) * (0.08 + 0.06 * m) * awake;
    }
  }
  return { root, anim };
}

// ---------------------------------------------------------------------------
// T. rex: two legs, big head, tiny arms, heavy tail. Sometimes roars.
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
  upper.add(mk([
    paint(ell(1.9, 1.0, 0.8, 0, 0, 0, 14, 10), SKIN, null, { stripe: 0.35 }),
    paint(ell(1.0, 0.9, 0.75, 1.0, 0.1, 0), SKIN, null, { stripe: 0.35 }),
    paint(ell(0.8, 0.55, 0.45, 1.7, 0.35, 0), SKIN, null),
  ]));

  const head = G(2.2, 0.75, 0);
  upper.add(head);
  const headParts = [
    paint(ell(0.8, 0.46, 0.42, 0.6, 0, 0), SKIN, null),
    paint(ell(0.7, 0.3, 0.3, 1.25, -0.04, 0), SKIN, null),
    paint(ell(0.2, 0.1, 0.5, 0.75, 0.38, 0, 8, 6), DARK, DARK),
    paint(ell(0.06, 0.06, 0.06, 0.85, 0.2, 0.35, 6, 4), 0xe0b030, 0xe0b030),
    paint(ell(0.06, 0.06, 0.06, 0.85, 0.2, -0.35, 6, 4), 0xe0b030, 0xe0b030),
  ];
  for (let i = 0; i < 6; i++) {
    const x = 0.55 + i * 0.15;
    headParts.push(paint(tooth(x, -0.3, 0.27, false), TEETH, TEETH));
    headParts.push(paint(tooth(x, -0.3, -0.27, false), TEETH, TEETH));
  }
  head.add(mk(headParts));

  const jaw = G(0.5, -0.22, 0);
  head.add(jaw);
  const jawParts = [paint(ell(0.62, 0.13, 0.26, 0.5, -0.02, 0, 10, 6), SKIN, null)];
  for (let i = 0; i < 5; i++) {
    const x = 0.25 + i * 0.15;
    jawParts.push(paint(tooth(x, 0.1, 0.2, true), TEETH, TEETH));
    jawParts.push(paint(tooth(x, 0.1, -0.2, true), TEETH, TEETH));
  }
  jaw.add(mk(jawParts));

  for (const sz of [1, -1]) {
    const arm = G(1.55, -0.55, sz * 0.5);
    arm.rotation.z = 0.5;
    arm.add(mk([paint(leg(0.6, 0.1, 0.06, 6), SKIN, null)]));
    upper.add(arm);
  }

  const tailRoot = G(-1.8, 0, 0);
  tailRoot.rotation.y = Math.PI;
  upper.add(tailRoot);
  const tail = makeChain(tailRoot, [0, 0, 0], 7, 1.35, 0.65, 0.07, SKIN, { stripe: 0.3 });

  // legs: thigh -> shin -> foot
  const HIP = 2.75;
  const legs = [[1, 0], [-1, Math.PI]].map(([sz, off]) => {
    const thigh = G(-0.2, HIP, sz * 0.72);
    thigh.add(mk([paint(leg(1.6, 0.55, 0.32), SKIN, null)]));
    const shin = G(0, -1.6, 0);
    shin.add(mk([paint(leg(1.5, 0.3, 0.17), DARK, DARK)]));
    thigh.add(shin);
    const foot = G(0, -1.5, 0);
    foot.add(mk([paint(ell(0.5, 0.1, 0.3, 0.25, -0.04, 0, 10, 6), DARK, DARK)]));
    shin.add(foot);
    body.add(thigh);
    return { thigh, shin, foot, off };
  });

  function anim(c) {
    const m = c.m, ph = c.phase, t = c.t;
    for (const l of legs) {
      const s = Math.sin(ph + l.off);
      const lift = Math.max(0, Math.cos(ph + l.off));
      l.thigh.rotation.z = 0.45 + s * 0.42 * m;
      l.shin.rotation.z = -0.9 - lift * 0.55 * m;
      l.foot.rotation.z = -(l.thigh.rotation.z + l.shin.rotation.z); // keep the foot level
    }
    body.position.y = -c.cr * 1.9 + Math.sin(ph * 2) * 0.06 * m;
    const awake = 1 - c.cr;
    upper.rotation.z = -0.12 + Math.sin(ph * 2) * 0.01;
    upper.rotation.y = Math.sin(ph) * 0.04 * m;
    head.rotation.z = Math.sin(t * 1.3) * 0.05 * awake - 0.45 * c.cr + 0.3 * c.ro;
    jaw.rotation.z = -(c.ro * 0.65 + Math.max(0, Math.sin(t * 2.1)) * 0.03 * awake);
    for (let i = 0; i < tail.length; i++) {
      tail[i].rotation.z = i === 0 ? 0.1 : -0.02;
      tail[i].rotation.y = Math.sin(t * 0.8 - i * 0.5 + ph * 0.5) * (0.05 + 0.05 * m) * awake;
    }
  }
  return { root, anim };
}

const WALKERS = [
  { name: 'sauropod', build: buildSauropod, count: 2, speed: 1.5, turn: 0.35, stride: 3.4,
    radius: 7, maxSlope: 0.55, half: [3.0, 1.2], idle: [10, 22], roars: false },
  { name: 'triceratops', build: buildTrike, count: 2, speed: 2.0, turn: 0.6, stride: 2.2,
    radius: 4, maxSlope: 0.65, half: [2.0, 0.9], idle: [6, 14], roars: false },
  { name: 'rex', build: buildRex, count: 1, speed: 3.2, turn: 0.55, stride: 3.6,
    radius: 5, maxSlope: 0.6, half: [2.2, 0.8], idle: [5, 12], roars: true },
];

// can a walker of this kind stand here?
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
// Pterosaur: crest, long beak, bat-like wings that flap, glide and fold.
// ---------------------------------------------------------------------------
const LEG = 0.95; // leg length, so a perched body sits this high

function wingGeometry(s, pts, cols, strip) {
  // pts: [A, B, C, D] membrane corners; strip: dark leading edge band
  const pos = [];
  const col = [];
  const tri = (a, b, c, ca, cb, cc) => {
    for (const [p, cl] of [[a, ca], [b, cb], [c, cc]]) {
      pos.push(p[0], p[1], p[2] * s);
      col.push(cl.r, cl.g, cl.b);
    }
  };
  const [A, B, C, D] = pts;
  const [cA, cB, cC, cD] = cols;
  tri(A, B, C, cA, cB, cC);
  tri(A, C, D, cA, cC, cD);
  const dark = new THREE.Color(0x4e3222);
  const A2 = [A[0] - 0.12, A[1] + 0.01, A[2]];
  const B2 = [B[0] - 0.12, B[1] + 0.01, B[2]];
  if (strip) {
    tri(A, B, B2, dark, dark, dark);
    tri(A, B2, A2, dark, dark, dark);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function buildPtero() {
  const SKIN = 0xb0703f;
  const BELLY = 0xe2c79a;
  const mA = new THREE.Color(0xb5835a); // membrane near the body
  const mB = new THREE.Color(0x8a5a3c); // membrane at the tips
  const root = G();

  const beak = cone(0.1, 1.3, 6);
  beak.translate(2.0, 0.3, 0);
  const crest = ell(0.45, 0.25, 0.035, 0, 0, 0, 10, 6);
  crest.rotateZ(0.5);
  crest.translate(1.55, 0.62, 0);
  const neck = seg(0.8, 0.17, 0.12, 7);
  neck.rotateZ(0.35);
  neck.translate(0.7, 0.05, 0);
  const tail = cone(0.09, 0.8, 5);
  tail.rotateY(Math.PI);
  tail.translate(-0.75, 0, 0);
  root.add(mk([
    paint(ell(0.85, 0.27, 0.27, 0, 0, 0, 12, 8), SKIN, BELLY),
    paint(neck, SKIN, BELLY),
    paint(ell(0.5, 0.15, 0.13, 1.75, 0.33, 0, 10, 6), SKIN, BELLY),
    paint(beak, 0xcdb98c, 0xcdb98c),
    paint(crest, 0xc8553a, 0xc8553a),
    paint(tail, SKIN, BELLY),
    paint(ell(0.04, 0.04, 0.04, 1.85, 0.4, 0.12, 5, 4), 0x111111, 0x111111),
    paint(ell(0.04, 0.04, 0.04, 1.85, 0.4, -0.12, 5, 4), 0x111111, 0x111111),
  ]));

  const legsG = [];
  for (const sz of [1, -1]) {
    const lg = G(0.15, -0.18, sz * 0.17);
    const foot = ell(0.18, 0.04, 0.09, 0.1, -LEG, 0, 6, 4);
    lg.add(mk([paint(leg(LEG - 0.15, 0.06, 0.035, 6), SKIN, SKIN), paint(foot, 0x4a4033, 0x4a4033)]));
    root.add(lg);
    legsG.push(lg);
  }

  const wings = [];
  for (const s of [1, -1]) {
    const inner = G(0.25, 0.05, s * 0.2);
    inner.add(new THREE.Mesh(
      wingGeometry(s, [[0.2, 0, 0], [-0.1, 0, 2.0], [-0.45, 0, 2.0], [-1.0, 0, 0]],
        [mA, mB, mB, mA], true), matWing));
    const outer = G(-0.1, 0, s * 2.0);
    outer.add(new THREE.Mesh(
      wingGeometry(s, [[0, 0, 0], [-0.6, 0, 2.1], [-1.2, 0, 2.1], [-0.35, 0, 0]],
        [mB, mB, mB, mB], true), matWing));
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

  // ---- walkers: spawn somewhere valid, away from each other -----------------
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
    const co = Math.cos(c.theta), si = Math.sin(c.theta);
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
    c.roarAt = sp.roars && Math.random() < 0.6 ? rand(1.5, 5) : 999;
  }

  for (const sp of WALKERS) {
    for (let n = 0; n < sp.count; n++) {
      const at = spawnPoint(sp, 30);
      if (!at) continue;
      const rig = sp.build();
      group.add(rig.root);
      rig.root.rotation.order = 'YZX';
      const c = {
        sp, rig, root: rig.root, x: at.x, z: at.z, y: 0, theta: rand(0, TAU),
        speed: 0, pitch: 0, roll: 0, mode: 'idle', tx: at.x, tz: at.z,
        idleT: rand(1, 6), idleClock: 0, roarAt: 999, walkT: 0, stuck: 0,
        phase: rand(0, TAU), m: 0, gr: 0, cr: 0, ro: 0, t: rand(0, 50),
        sv: rand(0.85, 1.1),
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

    // ---- decide what to do --------------------------------------------------
    if (c.mode === 'walk') {
      c.walkT -= dt;
      const dist = Math.hypot(c.tx - c.x, c.tz - c.z);
      if (sleepy || env.storm) beginIdle(c, 3);
      else if (dist < 4 + sp.radius * 0.3 || c.walkT <= 0) beginIdle(c);
    } else {
      c.idleT -= dt;
      c.idleClock += dt;
      if (sleepy) c.idleT = Math.max(c.idleT, 1);
      else if (c.idleT <= 0) {
        if (!env.storm && pickTarget(c)) c.mode = 'walk';
        else c.idleT = rand(2, 5);
      }
    }

    const asleep = sleepy && c.mode === 'idle' && c.speed < 0.2;
    c.gr += ((c.mode === 'idle' ? 1 : 0) - c.gr) * Math.min(1, dt * 0.7);
    c.cr += ((asleep ? 1 : 0) - c.cr) * Math.min(1, dt * (asleep ? 0.35 : 0.5));
    const roarOn = c.mode === 'idle' && !asleep &&
      c.idleClock > c.roarAt && c.idleClock < c.roarAt + 2.4 ? 1 : 0;
    c.ro += (roarOn - c.ro) * Math.min(1, dt * 4);

    // ---- steering -----------------------------------------------------------
    let targetSpeed = 0;
    if (c.mode === 'walk') {
      const want = Math.atan2(c.tz - c.z, c.tx - c.x);
      const diff = wrapPi(want - c.theta);
      const maxTurn = sp.turn * dt;
      c.theta += clamp(diff, -maxTurn, maxTurn);
      targetSpeed = sp.speed * c.sv * env.cold * (1 - 0.65 * Math.min(1, Math.abs(diff) / 1.2));

      // keep clear of the other dinosaurs
      for (const o of walkers) {
        if (o === c) continue;
        const dx = c.x - o.x, dz = c.z - o.z;
        const d = Math.hypot(dx, dz);
        const lim = sp.radius + o.sp.radius + 10;
        if (d < lim && d > 0.01) {
          const away = wrapPi(Math.atan2(dz, dx) - c.theta);
          c.theta += clamp(away, -maxTurn * 1.5, maxTurn * 1.5) * (1 - d / lim);
          if (d < lim * 0.6) targetSpeed *= 0.6;
        }
      }

      // look ahead: pick a new way if the ground in front is no good
      const co = Math.cos(c.theta), si = Math.sin(c.theta);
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

    c.speed += (targetSpeed - c.speed) * Math.min(1, dt * (targetSpeed > c.speed ? 0.8 : 1.5));
    const nx = c.x + Math.cos(c.theta) * c.speed * dt;
    const nz = c.z + Math.sin(c.theta) * c.speed * dt;
    if (c.speed > 0.001) {
      if (valid(nx, nz, sp)) { c.x = nx; c.z = nz; } else c.speed = 0;
    }

    c.phase = (c.phase + (c.speed / sp.stride) * dt * TAU) % TAU;
    c.m = Math.min(1, c.speed / sp.speed);

    // ---- sit on the ground, tilt with the slope -------------------------------
    const pose = groundPose(c);
    c.y += (pose.y - c.y) * Math.min(1, dt * 6);
    c.pitch += (pose.pitch - c.pitch) * Math.min(1, dt * 4);
    c.roll += (pose.roll - c.roll) * Math.min(1, dt * 4);
    c.root.position.set(c.x, c.y, c.z);
    c.root.rotation.set(c.roll, -c.theta, c.pitch, 'YZX');
    c.rig.anim(c);
  }

  // ---- pterosaurs --------------------------------------------------------------
  const fly = { speed: [9, 12], agl: [28, 55], turn: 0.42, rate: 1.3 };

  function pickFlightTarget(p) {
    const a = rand(0, TAU);
    const d = rand(0.3, 1) * ROAM * 1.6;
    p.tx = CENTER.x + Math.cos(a) * d;
    p.tz = CENTER.z + Math.sin(a) * d;
    p.timer = rand(20, 40);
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
      if (fliers.some((o) => o !== p && o.perch && Math.hypot(o.perch.x - x, o.perch.z - z) < 14)) continue;
      const score = h + rand(0, 6);
      if (score > bestScore) { bestScore = score; best = { x, z }; }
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
      rig, x, z, theta: rand(0, TAU), speed: rand(fly.speed[0], fly.speed[1]),
      y: height(x, z) + rand(30, 45), vy: 0, pitch: 0, bank: 0, omega: 0,
      phase: rand(0, TAU), amp: 0.05, fold: 0, tuck: 1, flapping: false, ft: rand(1, 4),
      mode: 'fly', intent: 'fly', flipT: null, tx: x, tz: z, timer: 0, agl: 35,
      dir: Math.random() < 0.5 ? 1 : -1, ph: rand(0, TAU), sv: rand(0.9, 1.1), perch: null,
    };
    pickFlightTarget(p);
    fliers.push(p);
  }

  let clock = 0;

  function stepFlier(p, dt, env) {
    const wings = p.rig.wings;

    // ---- decide: fly, or go and sit down --------------------------------------
    const wantPerch = env.light < 0.25 || env.storm;
    const perching = p.intent === 'perch';
    if (wantPerch !== perching) {
      if (p.flipT === null) p.flipT = rand(0, 8); // stagger, so they don't all move at once
      p.flipT -= dt;
      if (p.flipT <= 0) { p.intent = wantPerch ? 'perch' : 'fly'; p.flipT = null; }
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
    const dx = tx - p.x, dz = tz - p.z;
    const dist = Math.hypot(dx, dz);

    // ---- heading ----------------------------------------------------------------
    let omegaT = 0;
    if (p.mode === 'circle') {
      omegaT = p.dir * fly.turn;
      p.theta += omegaT * dt;
      p.timer -= dt;
      if (p.timer <= 0) { p.mode = 'fly'; pickFlightTarget(p); }
    } else if (p.mode !== 'perch') {
      const diff = wrapPi(Math.atan2(dz, dx) - p.theta);
      let rate = fly.turn;
      if (p.mode === 'land') rate *= 1.4 + clamp((15 - dist) / 5, 0, 3);
      const m = rate * dt;
      p.theta += clamp(diff, -m, m);
      omegaT = clamp(diff * 3, -rate, rate);
      p.timer -= dt;
      if (p.mode === 'fly' && (dist < 30 || p.timer <= 0)) {
        if (Math.random() < 0.4) {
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
    // soft boundary: turn back toward the middle
    if (p.mode === 'fly' || p.mode === 'circle') {
      const rx = p.x - CENTER.x, rz = p.z - CENTER.z;
      if (Math.hypot(rx, rz) > ROAM * 1.8) {
        const diff = wrapPi(Math.atan2(-rz, -rx) - p.theta);
        const m = fly.turn * 1.5 * dt;
        p.theta += clamp(diff, -m, m);
      }
    }
    p.omega += (omegaT - p.omega) * Math.min(1, dt * 3);

    // ---- speed and position ------------------------------------------------------
    const cruise = fly.speed[0] + (fly.speed[1] - fly.speed[0]) * 0.5;
    let speedT = cruise * p.sv;
    if (p.mode === 'circle') speedT *= 0.85;
    if (p.mode === 'land') speedT = clamp(dist * 0.3, 1.8, speedT);
    if (p.mode === 'perch') speedT = 0;
    p.speed += (speedT - p.speed) * Math.min(1, dt * 1.5);

    const w = state.wind;
    const wmag = Math.min((w?.speed ?? 0) * 0.05, 3) * (p.mode === 'perch' ? 0 : 1);
    const windX = Math.sin(w?.direction ?? 0) * wmag;
    const windZ = Math.cos(w?.direction ?? 0) * wmag;
    const co = Math.cos(p.theta), si = Math.sin(p.theta);
    p.x += (co * p.speed + windX) * dt;
    p.z += (si * p.speed + windZ) * dt;

    // ---- altitude ------------------------------------------------------------------
    const hs = Math.max(p.speed, 0.1);
    let targetY;
    if (p.mode === 'perch') {
      p.x += (p.perch.x - p.x) * Math.min(1, dt * 1.5);
      p.z += (p.perch.z - p.z) * Math.min(1, dt * 1.5);
      targetY = height(p.x, p.z) + LEG * 0.92;
      p.y += (targetY - p.y) * Math.min(1, dt * 3);
      p.vy = 0;
    } else {
      const look = p.speed * 1.4;
      let ground = Math.max(height(p.x, p.z), height(p.x + co * look, p.z + si * look));
      let agl = p.agl + Math.sin(clock * 0.5 + p.ph) * 2;
      if (p.mode === 'land') {
        agl = Math.min(agl, Math.max(LEG * 0.92, dist * 0.22));
        if (dist < 12) ground = height(p.x, p.z);
      }
      targetY = ground + agl;
      const vyT = clamp((targetY - p.y) * 0.9, -hs * 0.4, hs * 0.5);
      p.vy += (vyT - p.vy) * Math.min(1, dt * 2.5);
      p.y += p.vy * dt;
      const floor = height(p.x, p.z) + LEG * 0.9;
      if (p.y < floor) p.y = floor;
    }

    // ---- wings ------------------------------------------------------------------------
    const nearGround = p.mode === 'land' && dist < 25;
    p.ft -= dt;
    if (p.ft <= 0) {
      p.flapping = !p.flapping;
      p.ft = p.flapping ? rand(2, 4) : rand(5, 12);
    }
    const flap = p.mode !== 'perch' && (p.flapping || nearGround || p.vy > p.speed * 0.2);
    const ampT = p.mode === 'perch' ? 0 : flap ? 1 : 0.06;
    p.amp += (ampT - p.amp) * Math.min(1, dt * (flap ? 6 : 2));
    p.fold += ((p.mode === 'perch' ? 1 : 0) - p.fold) * Math.min(1, dt * 1.5);
    p.phase = (p.phase + fly.rate * (0.35 + 0.65 * p.amp) * dt * TAU) % TAU;
    const tuckT = p.mode === 'perch' || (p.mode === 'land' && dist < 14) ? 0 : 1;
    p.tuck += (tuckT - p.tuck) * Math.min(1, dt * 2);

    const stroke = Math.sin(p.phase) * p.amp;
    const lag = Math.sin(p.phase - 1.0) * p.amp;
    for (const wg of wings) {
      wg.inner.rotation.x = -wg.s * (stroke * 0.7 + 0.1 * (1 - p.amp)) + wg.s * 0.5 * p.fold;
      wg.inner.rotation.y = -wg.s * p.fold * 1.2;
      wg.outer.rotation.x = -wg.s * (lag * 0.55 - 0.05 * (1 - p.amp));
      wg.outer.rotation.y = -wg.s * p.fold * 0.55;
    }
    for (const lg of p.rig.legsG) lg.rotation.z = -1.3 * p.tuck + 0.12 * (1 - p.tuck);

    // ---- body orientation -------------------------------------------------------------
    const pitchT = p.mode === 'perch' ? 0.2 : clamp(Math.atan2(p.vy, hs), -0.5, 0.5);
    p.pitch += (pitchT - p.pitch) * Math.min(1, dt * 4);
    const bankT = p.mode === 'perch' ? 0 : clamp(Math.atan((p.omega * hs) / 8), -0.8, 0.8);
    p.bank += (bankT - p.bank) * Math.min(1, dt * 4);

    const bob = Math.sin(p.phase) * 0.12 * p.amp;
    p.rig.root.position.set(p.x, p.y + bob, p.z);
    p.rig.root.rotation.set(p.bank, -p.theta, p.pitch, 'YZX');
  }

  // ---- main update ----------------------------------------------------------------------
  function update(dt) {
    dt = Math.min(dt, 0.05);
    clock += dt;
    const light = daylight(state.hour);
    const env = {
      light,
      storm: (state.rain ?? 0) > 0.6 && (state.wind?.speed ?? 0) > 8,
      cold: (state.temperature ?? 10) < 0 ? 0.75 : 1,
    };

    // a light frost on the animals when it snows
    const snow = smooth(0, 1.2, state.snowDepth ?? 0);
    const frost = snow * 0.2 * (0.25 + 0.75 * light);
    matSolid.emissive.setRGB(0.8, 0.85, 0.9).multiplyScalar(frost);
    matWing.emissive.copy(matSolid.emissive);

    for (const c of walkers) stepWalker(c, dt, env);
    for (const p of fliers) stepFlier(p, dt, env);
  }

  const api = { group, walkers, fliers, update };
  update(0.016); // place everything before the first frame
  return api;
}