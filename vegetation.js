import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { height, riverX, waterfallPool } from './terrain.js';
import { state } from './state.js';
import { applyWhite } from './whiten.js';

// ---------------------------------------------------------------------------
// Vegetation v2
//  - trees are grown from real trunks and branches, with lumpy leaf clusters
//    sitting on the branch tips (so winter trees show their branch skeleton)
//  - 3 pine shapes, 3 broadleaf shapes, 2 birches, 2 dead trees, 2 bushes
//  - curved, tapered grass blades in clumps, tall grass on the river banks,
//    meadow flowers in spring / summer, reeds around the swamp
//  - every instance gets its own size, rotation and a slight colour shift
// ---------------------------------------------------------------------------

const SWAMP = { x: 34, z: -40 };
const SWAMP_R = 40;
const VIEW = { x: 0, z: -15, r: 80 };   // no trees inside this circle (keeps the view open)
const GRASS_RADIUS = 150;               // grass is scattered this far around VIEW
const GRASS_RIVER_CLEAR = 14;           // grass stays this far from the river centre line

const SEASON_TINT = {
  spring: { grass: 0x6aa84f, broadleaf: 0x7fb069, pine: 0x2d5a27 },
  summer: { grass: 0x7fb069, broadleaf: 0x5c8a3e, pine: 0x2d5a27 },
  autumn: { grass: 0xb09a4f, broadleaf: 0xb07f4f, pine: 0x2d5a27 },
  winter: { grass: 0x9aa0a8, broadleaf: 0x8d8075, pine: 0x2d5a27 },
};
const SEASON_COL = {};
for (const [k, v] of Object.entries(SEASON_TINT)) {
  SEASON_COL[k] = { grass: new THREE.Color(v.grass), broadleaf: new THREE.Color(v.broadleaf), pine: new THREE.Color(v.pine) };
}

const GRASS = new THREE.Color(0x6aa84f);
const GRASS_DARK = new THREE.Color(0x4f7a38);
const PINE_LEAF = new THREE.Color(0x2d5a27);
const BROAD_LEAF = new THREE.Color(0x7fb069);
const DEAD = new THREE.Color(0x8d8075);

const { smoothstep, clamp } = THREE.MathUtils;
const TAU = Math.PI * 2;
const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);

// ---------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// cheap smooth pseudo-noise, roughly -1..1
function lumpNoise(x, y, z) {
  return (
    (Math.sin(x * 1.7 + Math.sin(y * 2.3)) * Math.cos(z * 1.9 + Math.sin(x * 1.1)) +
      Math.sin(y * 2.9 + z * 1.3) * 0.5) / 1.5
  );
}
const hash2 = (a, b) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function paint(geo, fn) {
  const p = geo.attributes.position;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    fn(c, p.getX(i), p.getY(i), p.getZ(i), i);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

// non-indexed, position + normal + color only (so everything can be merged)
function finish(geo) {
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  if (!geo.attributes.normal) geo.computeVertexNormals();
  return geo.index ? geo.toNonIndexed() : geo;
}

// paint, weld duplicate vertices and recompute normals so the surface shades smoothly
function smoothFinish(geo, paintFn) {
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  if (geo.attributes.normal) geo.deleteAttribute('normal');
  paint(geo, paintFn);
  geo = mergeVertices(geo);
  geo.computeVertexNormals();
  return geo.toNonIndexed();
}

const join = (parts) => mergeGeometries(parts);

function upNormals(geo) {
  const n = geo.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return geo;
}

// ---------------------------------------------------------------------------
// wood: tapered limbs and recursive branches
// ---------------------------------------------------------------------------
function limb(from, to, r0, r1, seg = 6) {
  const dir = new V3().subVectors(to, from);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, seg + 3, 4, false);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { // irregular, furrowed surface
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.13 * lumpNoise((x / r0) * 3, y * 4, (z / r0) * 3);
    p.setX(i, x * k); p.setZ(i, z * k);
  }
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
  g.translate(from.x, from.y, from.z);
  return g;
}

function barkPainter(bark, base = 4) {
  return (c, x, y, z) =>
    c.copy(bark).multiplyScalar(
      (0.7 + 0.3 * clamp(y / base, 0, 1)) * (0.82 + 0.3 * lumpNoise(x * 4, y * 1.5, z * 4)) *
        (0.84 + 0.24 * Math.abs(lumpNoise(x * 17, y * 2.2, z * 17)))
    );
}

function addLimb(ctx, a, b, r0, r1, seg) {
  ctx.wood.push(finish(paint(limb(a, b, r0, Math.max(r1, 0.02), seg), ctx.paintFn)));
}

function growBranch(ctx, start, dir, len, r, depth, o = {}) {
  const { rng } = ctx;
  const end = start.clone().addScaledVector(dir, len);
  addLimb(ctx, start, end, r, r * 0.6, 5);
  if (depth === 0) { ctx.tips.push(end); return; }
  const kids = 2 + (rng() < (o.third ?? 0.4) ? 1 : 0);
  for (let i = 0; i < kids; i++) {
    const d = new V3(
      dir.x + (rng() - 0.5) * (o.spread ?? 1.1),
      dir.y + (o.up ?? 0.15) + (rng() - 0.3) * 0.4,
      dir.z + (rng() - 0.5) * (o.spread ?? 1.1)
    ).normalize();
    growBranch(ctx, end, d, len * (0.6 + rng() * 0.2), r * 0.55, depth - 1, o);
  }
}

// ---------------------------------------------------------------------------
// leaf cluster: a lumpy sphere, darker underneath, lighter on top
// ---------------------------------------------------------------------------
function blob(rng, cx, cy, cz, r, base, o = {}) {
  const sy = o.squash ?? 0.85;
  const lump = o.lump ?? 0.22;
  const g = new THREE.SphereGeometry(1, 10, 7);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const p = g.attributes.position;
  const ox = rng() * 50, oy = rng() * 50, oz = rng() * 50;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = r * (1
      + lump * lumpNoise(x * 1.5 + ox, y * 1.5 + oy, z * 1.5 + oz)
      + 0.05 * lumpNoise(x * 4.5 + oy, y * 4.5 + oz, z * 4.5 + ox));
    p.setXYZ(i, cx + x * k, cy + y * k * sy, cz + z * k);
  }
  const col = base.clone().offsetHSL((rng() - 0.5) * 0.025, 0, (rng() - 0.5) * 0.07);
  const gain = 0.9 + rng() * 0.2;
  return smoothFinish(g, (c, x, y, z) => {
    const t = clamp((y - cy) / (r * sy), -1, 1) * 0.5 + 0.5;
    c.copy(col).multiplyScalar(gain * (0.66 + 0.46 * t) * (0.92 + 0.1 * lumpNoise(x * 2, y * 2, z * 2)));
  });
}

// ---------------------------------------------------------------------------
// individual leaves around a cluster, to break up the smooth outline. Both
// windings are emitted with an outward normal, so backs are not shaded black.
// ---------------------------------------------------------------------------
function leafCards(rng, cx, cy, cz, r, sy, base, count, size) {
  const pos = [], nor = [], col = [];
  const c = new THREE.Color();
  const n = new V3(), a = new V3(), b = new V3(), mid = new V3();
  for (let i = 0; i < count; i++) {
    const u = rng() * 2 - 1, t = rng() * TAU, q = Math.sqrt(1 - u * u);
    n.set(q * Math.cos(t), u, q * Math.sin(t));
    const d = r * (0.82 + rng() * 0.4);
    mid.set(cx + n.x * d, cy + n.y * d * sy, cz + n.z * d);
    a.set(rng() - 0.5, rng() - 0.7, rng() - 0.5).normalize();
    b.crossVectors(a, n).normalize();
    const len = size * (0.7 + rng() * 0.6);
    const pts = [
      mid.clone().addScaledVector(a, -len), mid.clone().addScaledVector(b, len * 0.55),
      mid.clone().addScaledVector(a, len), mid.clone().addScaledVector(b, -len * 0.55),
    ];
    c.copy(base).offsetHSL((rng() - 0.5) * 0.05, 0, (rng() - 0.5) * 0.1)
      .multiplyScalar(0.72 + 0.48 * (u * 0.5 + 0.5));
    const nn = n.clone().add(UP).normalize();
    for (const k of [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]) {
      pos.push(pts[k].x, pts[k].y, pts[k].z);
      nor.push(nn.x, nn.y, nn.z);
      col.push(c.r, c.g, c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function leafyCluster(rng, x, y, z, r, base, o = {}, count = 70, size = 0.17) {
  return join([
    blob(rng, x, y, z, r * 0.78, base.clone().multiplyScalar(0.8), o),
    leafCards(rng, x, y, z, r, o.squash ?? 0.85, base, count, size),
  ]);
}

// ---------------------------------------------------------------------------
// tree builders. Each returns { wood, leaves, height, canopyY } (base at y = 0)
// ---------------------------------------------------------------------------
function buildBroadleaf(seed, o = {}) {
  const rng = makeRng(seed);
  const wide = o.wide ?? 1;
  const ctx = { rng, wood: [], tips: [], paintFn: barkPainter(new THREE.Color(0x6d4c41), 4) };

  const trunkH = (o.trunkH ?? 3.1) + rng() * 0.9;
  let pos = new V3(0, -0.2, 0), rad = 0.5;
  const pts = [];
  for (let i = 0; i < 3; i++) {
    const d = new V3((rng() - 0.5) * 0.3, 1, (rng() - 0.5) * 0.3).normalize();
    const next = pos.clone().addScaledVector(d, trunkH / 3 + (i === 0 ? 0.07 : 0));
    addLimb(ctx, pos, next, rad, rad * 0.78, 8);
    pos = next; rad *= 0.78; pts.push(pos.clone());
  }
  for (let k = 0; k < 4; k++) { // root flare
    const a = (k / 4) * TAU + rng();
    addLimb(ctx, new V3(0, 0.6, 0), new V3(Math.cos(a) * 0.85, -0.2, Math.sin(a) * 0.85), 0.2, 0.07, 5);
  }
  const nL = 5 + Math.floor(rng() * 3);
  for (let k = 0; k < nL; k++) {
    const a = (k / nL) * TAU + rng() * 0.8;
    const dir = new V3(Math.cos(a), 0.55 + rng() * 0.4, Math.sin(a)).normalize();
    const start = new V3().lerpVectors(pts[0], pts[2], 0.3 + rng() * 0.7);
    growBranch(ctx, start, dir, (1.9 + rng() * 0.9) * wide, 0.2, 1, { spread: 1.0, up: 0.2 });
  }
  growBranch(ctx, pts[2], new V3(0, 1, 0), 1.5, 0.2, 1, { spread: 0.9 });

  const leaves = [];
  let cy = 0, n = 0, top = 0;
  const add = (c, r, squash) => {
    leaves.push(leafyCluster(rng, c.x, c.y, c.z, r, BROAD_LEAF, { squash }));
    cy += c.y; n++; top = Math.max(top, c.y + r * squash);
  };
  for (const t of ctx.tips) add(t, (1.1 + rng() * 0.5) * wide, 0.85);
  for (let k = 0; k < 3; k++) {
    add(new V3((rng() - 0.5) * 1.6, trunkH + 1.4 + rng() * 1.6, (rng() - 0.5) * 1.6), 1.7 + rng() * 0.4, 0.85);
  }
  return { wood: join(ctx.wood), leaves: join(leaves), height: top, canopyY: cy / n };
}

function buildSpruce(seed, o = {}) {
  const rng = makeRng(seed);
  const tiers = o.tiers ?? 8, H = o.height ?? 9.5, R = o.radius ?? 2.1;
  const bark = barkPainter(new THREE.Color(0x5d4037), 3);
  const trunk = new THREE.CylinderGeometry(0.07, 0.3, H * 0.95, 8, 5);
  trunk.translate(0, H * 0.475 - 0.2, 0);
  const wood = [finish(paint(trunk, bark))];
  const leaves = [];

  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1);
    const y0 = 1.5 + f * (H - 3.6);
    const r = R * (1 - f * 0.82) + 0.15;
    const h = (2.5 - f * 0.9) * (H / 9.5) + 0.5;
    const sd = rng() * 10;
    const g = new THREE.ConeGeometry(r, h, 10, 2, false);
    const p = g.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const x = p.getX(j), y = p.getY(j), z = p.getZ(j);
      if (Math.hypot(x, z) < 1e-3) continue;
      const a = Math.atan2(z, x);
      let k = 1;
      if (y < -h / 2 + 1e-3) {              // ragged, drooping skirt
        k = 1 + 0.12 * Math.sin(a * 3 + sd) + 0.07 * Math.sin(a * 7 + sd * 2);
        p.setY(j, y - 0.045 * r * (0.5 + 0.5 * Math.sin(a * 5 + sd)) * 4);
      } else if (Math.abs(y) < 1e-3) {      // concave profile
        k = 0.78;
      }
      p.setX(j, x * k); p.setZ(j, z * k);
    }
    g.rotateY(rng() * TAU);
    const ox = (rng() - 0.5) * 0.2, oz = (rng() - 0.5) * 0.2;
    g.translate(ox, y0 + h / 2, oz);
    const jit = 0.92 + rng() * 0.16;
    for (let n = 0; n < 14; n++) {
      const a = (n / 14) * TAU + rng() * 0.4;
      leaves.push(leafCards(rng, ox + Math.cos(a) * r * 0.9, y0 + 0.1, oz + Math.sin(a) * r * 0.9,
        0.28, 0.5, PINE_LEAF, 7, 0.15));
    }
    leaves.push(smoothFinish(g, (c, x, y, z) => {
      const rr = Math.min(1, Math.hypot(x - ox, z - oz) / r);
      c.copy(PINE_LEAF).multiplyScalar((0.5 + 0.55 * rr) * (0.82 + 0.3 * clamp(y / H, 0, 1)) * jit);
    }));
  }
  return { wood: join(wood), leaves: join(leaves), height: H, canopyY: H * 0.55 };
}

function buildScotsPine(seed) {
  const rng = makeRng(seed);
  const H = 7.2 + rng() * 1.2;
  const low = new THREE.Color(0x5e4b3e), high = new THREE.Color(0xa5663a);
  const ctx = {
    rng, wood: [], tips: [],
    paintFn: (c, x, y, z) =>
      c.copy(low).lerp(high, smoothstep(y, H * 0.35, H * 0.8)).multiplyScalar(0.85 + 0.3 * lumpNoise(x * 4, y * 1.5, z * 4)),
  };
  let pos = new V3(0, -0.2, 0), rad = 0.32;
  const pts = [];
  for (let i = 0; i < 3; i++) {
    const d = new V3((rng() - 0.5) * 0.22, 1, (rng() - 0.5) * 0.22).normalize();
    const next = pos.clone().addScaledVector(d, H / 3);
    addLimb(ctx, pos, next, rad, rad * 0.65, 8);
    pos = next; rad *= 0.65; pts.push(pos.clone());
  }
  const leaves = [];
  const col = PINE_LEAF.clone().offsetHSL(0, 0, 0.02);
  const nL = 4 + Math.floor(rng() * 2);
  for (let k = 0; k < nL; k++) {
    const a = (k / nL) * TAU + rng();
    const dir = new V3(Math.cos(a), 0.35 + rng() * 0.3, Math.sin(a)).normalize();
    const start = new V3().lerpVectors(pts[0], pts[2], 0.45 + rng() * 0.55);
    growBranch(ctx, start, dir, 1.8 + rng() * 0.8, 0.12, 0, {});
  }
  for (const t of ctx.tips) leaves.push(leafyCluster(rng, t.x, t.y + 0.25, t.z, 1.5 + rng() * 0.6, col, { squash: 0.5, lump: 0.25 }, 110, 0.15));
  leaves.push(leafyCluster(rng, 0, H + 0.4, 0, 1.7, col, { squash: 0.55, lump: 0.25 }, 120, 0.15));
  return { wood: join(ctx.wood), leaves: join(leaves), height: H + 1.1, canopyY: H * 0.85 };
}

function buildBirch(seed) {
  const rng = makeRng(seed);
  const H = 5.2 + rng() * 1.4;
  const ctx = { rng, wood: [], tips: [], paintFn: () => {} };

  const trunk = new THREE.CylinderGeometry(0.07, 0.17, H, 7, 14);
  trunk.translate(0, H / 2, 0);
  const tp = trunk.attributes.position;
  const bend = rng() * 6;
  for (let i = 0; i < tp.count; i++) {
    const t = tp.getY(i) / H;
    tp.setX(i, tp.getX(i) + Math.sin(t * 3 + bend) * 0.18 * t);
  }
  const wood = [finish(paint(trunk, (c, x, y, z) => {
    const ring = Math.round(((Math.atan2(z, x) + Math.PI) / TAU) * 7);
    const mark = hash2(Math.floor(y * 3.1), ring) > 0.78 ? 0.22 : 1;
    c.setRGB(0.9, 0.88, 0.82).multiplyScalar(mark * (y < 0.5 ? 0.6 : 1));
  }))];
  ctx.wood = wood;
  ctx.paintFn = (c) => c.setRGB(0.72, 0.68, 0.62);

  const nL = 5 + Math.floor(rng() * 2);
  for (let k = 0; k < nL; k++) {
    const a = rng() * TAU;
    const start = new V3(0, H * (0.45 + (k / nL) * 0.5), 0);
    const dir = new V3(Math.cos(a), 0.9 + rng() * 0.5, Math.sin(a)).normalize();
    growBranch(ctx, start, dir, 1.2 + rng() * 0.6, 0.06, 0, {});
  }
  const col = BROAD_LEAF.clone().offsetHSL(0, 0, 0.03);
  const leaves = [];
  let cy = 0, n = 0, top = 0;
  const add = (c, r) => { leaves.push(leafyCluster(rng, c.x, c.y, c.z, r, col, { squash: 1.1, lump: 0.24 }, 60, 0.12)); cy += c.y; n++; top = Math.max(top, c.y + r * 1.1); };
  for (const t of ctx.tips) add(t, 0.8 + rng() * 0.35);
  add(new V3(0, H + 0.6, 0), 1.0);
  return { wood: join(ctx.wood), leaves: join(leaves), height: top, canopyY: cy / n };
}

function buildDead(seed) {
  const rng = makeRng(seed);
  const ctx = { rng, wood: [], tips: [], paintFn: barkPainter(DEAD, 3) };
  const H = 4.6 + rng() * 1.4;
  let pos = new V3(0, -0.2, 0), rad = 0.26;
  const pts = [];
  for (let i = 0; i < 3; i++) {
    const d = new V3((rng() - 0.5) * 0.5, 1, (rng() - 0.5) * 0.5).normalize();
    const next = pos.clone().addScaledVector(d, H / 3);
    addLimb(ctx, pos, next, rad, i === 2 ? 0.03 : rad * 0.72, 6);
    pos = next; rad *= 0.72; pts.push(pos.clone());
  }
  const nL = 4 + Math.floor(rng() * 3);
  for (let k = 0; k < nL; k++) {
    const a = (k / nL) * TAU + rng();
    const dir = new V3(Math.cos(a), 0.2 + rng() * 0.8, Math.sin(a)).normalize();
    const start = new V3().lerpVectors(pts[0], pts[2], 0.2 + rng() * 0.75);
    growBranch(ctx, start, dir, 1.2 + rng() * 0.8, 0.11, 2, { spread: 1.4, up: 0.05, third: 0.3 });
  }
  for (let k = 0; k < 3; k++) { // broken stubs
    const a = rng() * TAU;
    const start = new V3(0, 0.8 + rng() * (H - 1.5), 0);
    addLimb(ctx, start, start.clone().add(new V3(Math.cos(a) * 0.5, 0.15, Math.sin(a) * 0.5)), 0.08, 0.05, 5);
  }
  return { wood: join(ctx.wood), leaves: null, height: H + 1, canopyY: H * 0.6 };
}

function buildBush(seed) {
  const rng = makeRng(seed);
  const ctx = { rng, wood: [], tips: [], paintFn: barkPainter(new THREE.Color(0x5a4636), 0.5) };
  const stems = 4;
  for (let k = 0; k < stems; k++) {
    const a = (k / stems) * TAU + rng();
    const dir = new V3(Math.cos(a) * 0.7, 1, Math.sin(a) * 0.7).normalize();
    growBranch(ctx, new V3(0, -0.05, 0), dir, 0.9 + rng() * 0.5, 0.05, 0, {});
  }
  const col = BROAD_LEAF.clone().offsetHSL(0, 0, -0.02);
  const leaves = [];
  let top = 0;
  for (const t of ctx.tips) { const r = 0.5 + rng() * 0.3; leaves.push(leafyCluster(rng, t.x, t.y, t.z, r, col, { squash: 0.8, lump: 0.28 }, 40, 0.1)); top = Math.max(top, t.y + r); }
  leaves.push(blob(rng, 0, 0.55, 0, 0.75, col, { squash: 0.8, lump: 0.28 }));
  leaves.push(blob(rng, (rng() - 0.5) * 0.6, 0.8, (rng() - 0.5) * 0.6, 0.65, col, { squash: 0.8, lump: 0.28 }));
  return { wood: join(ctx.wood), leaves: join(leaves), height: top, canopyY: 0.9 };
}

// ---------------------------------------------------------------------------
// grass / reeds: curved, tapered blades in a tuft
// ---------------------------------------------------------------------------
function grassGeo(seed, o) {
  const rng = makeRng(seed);
  const { blades, hMin, hMax, spread, wBase, dry = 0, light = GRASS, dark = GRASS_DARK } = o;
  const S = 3;
  const pos = [], col = [], nor = [], idx = [];
  const c = new THREE.Color();
  for (let b = 0; b < blades; b++) {
    const h = hMin + rng() * (hMax - hMin);
    const ox = (rng() - 0.5) * spread, oz = (rng() - 0.5) * spread;
    const lean = (0.08 + rng() * 0.4) * h;
    const w = wBase * (0.8 + rng() * 0.5);
    const facing = rng() * TAU, bendDir = rng() * TAU;
    const base = new THREE.Color().lerpColors(dark, light, rng());
    if (rng() < dry) base.lerp(new THREE.Color(0xb8a24a), 0.5);
    const v0 = pos.length / 3;
    for (let j = 0; j <= S; j++) {
      const t = j / S;
      const width = w * Math.pow(1 - t, 0.7);
      const curve = lean * t * t;
      const cx = ox + Math.cos(bendDir) * curve;
      const cz = oz + Math.sin(bendDir) * curve;
      const y = h * t - curve * 0.25;
      const ax = (Math.cos(facing) * width) / 2, az = (Math.sin(facing) * width) / 2;
      pos.push(cx - ax, y, cz - az, cx + ax, y, cz + az);
      c.copy(base).multiplyScalar(0.5 + 0.7 * t);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      nor.push(0, 1, 0, 0, 1, 0);
    }
    for (let j = 0; j < S; j++) {
      const l0 = v0 + j * 2, r0 = l0 + 1, l1 = l0 + 2, r1 = l0 + 3;
      idx.push(l0, r0, l1, r0, r1, l1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

// a rosette of arching fronds with paired leaflets
function fernGeo(seed) {
  const rng = makeRng(seed);
  const pos = [], col = [];
  const c = new THREE.Color();
  const fronds = 9, S = 9;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * TAU + rng() * 0.5;
    const len = 0.7 + rng() * 0.5, rise = 0.45 + rng() * 0.45;
    const dx = Math.cos(a), dz = Math.sin(a);
    const at = (t) => [dx * len * t, rise * Math.sin(t * 2.3), dz * len * t];
    for (let j = 1; j < S; j++) {
      const t = j / S;
      const p = at(t), q = at(t + 0.9 / S);
      const w = 0.2 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1));
      for (const side of [-1, 1]) {
        const tip = [p[0] - dz * w * side + dx * 0.07, p[1] - w * 0.2, p[2] + dx * w * side + dz * 0.07];
        c.setHex(0x3f7a35).lerp(new THREE.Color(0x86b84e), t).offsetHSL(0, 0, (rng() - 0.5) * 0.06);
        for (const v of [p, tip, q]) { pos.push(...v); col.push(c.r, c.g, c.b); }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.length, 3));
  return upNormals(g);
}

function flowerGeo(petal) {
  const stem = new THREE.Color(0x4f7a38);
  const parts = [];
  for (let k = 0; k < 2; k++) {
    const g = new THREE.PlaneGeometry(0.025, 0.5, 1, 1);
    g.translate(0, 0.25, 0);
    g.rotateY((k * Math.PI) / 2);
    parts.push(upNormals(finish(paint(g, (c, x, y) => c.copy(stem).multiplyScalar(0.7 + y)))));
  }
  const head = new THREE.CircleGeometry(0.1, 7);
  head.rotateX(-Math.PI / 2 + 0.35);
  head.translate(0, 0.52, 0);
  parts.push(upNormals(finish(paint(head, (c) => c.copy(petal)))));
  const eye = new THREE.CircleGeometry(0.035, 6);
  eye.rotateX(-Math.PI / 2 + 0.35);
  eye.translate(0, 0.53, 0);
  parts.push(upNormals(finish(paint(eye, (c) => c.setHex(0xf2c230)))));
  return join(parts);
}

// ---------------------------------------------------------------------------
// placement
// ---------------------------------------------------------------------------
function slopeSteep(x, z, max) {
  const step = 1.5;
  const hx = (height(x + step, z) - height(x - step, z)) / (2 * step);
  const hz = (height(x, z + step) - height(x, z - step)) / (2 * step);
  return Math.hypot(hx, hz) > max;
}

// distance from the river toward the bluff, and offset along the river
const fallLocal = (x, z) => ({
  s: (x - riverX(waterfallPool.z)) * waterfallPool.side,
  w: z - waterfallPool.z,
});
// plunge pool, falling water and upper stream: nothing grows here
function inWaterfallWater(x, z) {
  const { s, w } = fallLocal(x, z);
  const pool = Math.hypot(s - waterfallPool.distance, w) < waterfallPool.radius + 1.5;
  const stream = s > 0 && s < 47 && Math.abs(w) < 4.5;
  return pool || stream;
}

function ground(x, z, { slope = 0.5, river = 26, avoidView = false, swampPad = 6 } = {}) {
  const h = height(x, z);
  if (!Number.isFinite(h)) return null;
  if (avoidView && Math.hypot(x - VIEW.x, z - VIEW.z) < VIEW.r) return null;
  if (Math.abs(x - riverX(z)) < river) return null;
  if (Math.hypot(x - SWAMP.x, z - SWAMP.z) < SWAMP_R + swampPad) return null;
  if (inWaterfallWater(x, z)) return null;
  if (slopeSteep(x, z, slope)) return null;
  return { x, z, h };
}

// ---------------------------------------------------------------------------
// wind sway. Bends from the base up (stiff low, flexible high), so trunk and
// crown move together. Both meshes of a tree use the same instance phase.
// ---------------------------------------------------------------------------
// Must run AFTER applyWhite. The hook belongs on the material: three.js never
// calls onBeforeCompile on a mesh.
function applySway(mesh, amp, flutter = 0) {
  const uniforms = {
    uTime: { value: 0 },
    uWindSpeed: { value: 0 },
    uWindDir: { value: new THREE.Vector2(1, 0) },
    uAmp: { value: amp },
    uFlutter: { value: flutter },
  };
  mesh.userData.swayUniforms = uniforms;
  const material = mesh.material;
  const previousCompile = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    previousCompile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        'void main()',
        `uniform float uTime;
uniform float uWindSpeed;
uniform vec2 uWindDir;
uniform float uAmp;
uniform float uFlutter;
attribute float aSwayBase;
attribute float aSwayTop;
void main()`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vec4 swayWorld = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
float swayT = clamp( ( swayWorld.y - aSwayBase ) / max( aSwayTop - aSwayBase, 0.001 ), 0.0, 1.0 );
float sway = swayT * swayT;
float ph = uTime * 2.2 + ( instanceMatrix[3].x + instanceMatrix[3].z ) * 0.05 + float( gl_InstanceID ) * 0.7;
float angle = ( sin( ph ) * 0.7 + sin( ph * 2.3 + 1.7 ) * 0.3 ) * uWindSpeed;
// gusts roll across the landscape in the wind direction
float along = dot( instanceMatrix[3].xz, uWindDir );
float gust = 0.65 + 0.7 * pow( 0.5 + 0.5 * sin( along * 0.07 - uTime * 1.4 ), 3.0 );
vec3 swayOffset = vec3( uWindDir.x, 0.0, uWindDir.y ) * ( angle + uWindSpeed * 0.35 ) * gust * sway * uAmp;
// quick small trembling of individual leaves
float tremble = sin( uTime * 9.0 + swayWorld.x * 5.1 + swayWorld.y * 4.3 + swayWorld.z * 4.7 );
swayOffset += vec3( 0.6, 1.0, -0.5 ) * tremble * uFlutter * swayT * ( 0.15 + uWindSpeed ) * gust;
transformed += inverse( mat3( instanceMatrix ) ) * swayOffset;`
      );
  };
  material.customProgramCacheKey = function () {
    return previousKey.call(this) + '|sway';
  };
}

// ---------------------------------------------------------------------------
export function createVegetation(scene) {
  const rng = makeRng(20240611);
  const group = new THREE.Group();

  // ---- tree kinds ---------------------------------------------------------
  const KINDS = {
    pine: {
      tint: 'pine', deciduous: false, scale: [0.8, 1.35],
      variants: [buildSpruce(11), buildSpruce(12, { tiers: 6, height: 7.5, radius: 2.7 }), buildScotsPine(13)],
    },
    broadleaf: {
      tint: 'broadleaf', deciduous: true, scale: [0.8, 1.3],
      variants: [buildBroadleaf(21), buildBroadleaf(22, { wide: 1.15 }), buildBroadleaf(23, { trunkH: 3.6 })],
    },
    birch: {
      tint: 'broadleaf', deciduous: true, scale: [0.85, 1.3],
      variants: [buildBirch(31), buildBirch(32)],
    },
    dead: {
      tint: 'dead', deciduous: false, scale: [0.8, 1.2],
      variants: [buildDead(41), buildDead(42)],
    },
    bush: {
      tint: 'broadleaf', deciduous: true, scale: [0.8, 1.6],
      variants: [buildBush(51), buildBush(52)],
    },
  };
  const placed = { pine: [], broadleaf: [], birch: [], dead: [], bush: [] };

  const BIOMES = [
    { pine: 0.8, broadleaf: 0.1, birch: 0.1 },      // conifer stand
    { pine: 0.15, broadleaf: 0.55, birch: 0.3 },    // mixed woodland
    { pine: 0.05, broadleaf: 0.45, birch: 0.5 },    // birch grove
  ];
  const pick = (w) => {
    let r = rng();
    for (const [k, v] of Object.entries(w)) { if ((r -= v) <= 0) return k; }
    return 'broadleaf';
  };

  for (let i = 0; i < 14; i++) {
    const cx = (rng() - 0.5) * 460, cz = (rng() - 0.5) * 460;
    const radius = 30 + rng() * 45;
    const count = 5 + Math.floor(rng() * 7);
    const biome = BIOMES[Math.floor(rng() * BIOMES.length)];
    for (let j = 0; j < count; j++) {
      const a = rng() * TAU, r = Math.sqrt(rng()) * radius;
      const p = ground(cx + Math.cos(a) * r, cz + Math.sin(a) * r, { avoidView: true });
      if (!p) continue;
      placed[pick(biome)].push(p);
      if (rng() < 0.3) { // understorey bush next to the tree
        const b = ground(p.x + (rng() - 0.5) * 9, p.z + (rng() - 0.5) * 9, { avoidView: true, slope: 0.45 });
        if (b) placed.bush.push(b);
      }
    }
  }
  for (let i = 0; i < 30; i++) { // lone trees
    const p = ground((rng() - 0.5) * 460, (rng() - 0.5) * 460, { avoidView: true });
    if (p) placed[pick(BIOMES[1])].push(p);
  }
  for (let i = 0; i < 22; i++) { // dead trees around the swamp
    const a = rng() * TAU, r = SWAMP_R + 8 + rng() * 45;
    const p = ground(SWAMP.x + Math.cos(a) * r, SWAMP.z + Math.sin(a) * r);
    if (p) placed.dead.push(p);
  }
  for (let i = 0; i < 90; i++) { // free-standing bushes, also in the open view
    const a = rng() * TAU, r = Math.sqrt(rng()) * 140;
    const p = ground(VIEW.x + Math.cos(a) * r, VIEW.z + Math.sin(a) * r, { slope: 0.45, river: 16 });
    if (p) placed.bush.push(p);
  }

  // ---- grass, tall grass, reeds, flowers ---------------------------------
  const grassPts = [], tallPts = [];
  for (let i = 0; i < 620; i++) {
    const a = rng() * TAU, r = Math.sqrt(rng()) * GRASS_RADIUS;
    const c = ground(VIEW.x + Math.cos(a) * r, VIEW.z + Math.sin(a) * r, { slope: 0.75, river: GRASS_RIVER_CLEAR });
    if (!c) continue;
    const n = 6 + Math.floor(rng() * 8);
    for (let j = 0; j < n; j++) {
      const a2 = rng() * TAU, r2 = Math.sqrt(rng()) * 5.5;
      const p = ground(c.x + Math.cos(a2) * r2, c.z + Math.sin(a2) * r2, { slope: 0.8, river: GRASS_RIVER_CLEAR });
      if (p) (rng() < 0.2 ? tallPts : grassPts).push(p);
    }
  }
  for (let i = 0; i < 70; i++) { // tall grass along the river banks
    const z = VIEW.z + (rng() - 0.5) * 260;
    const side = rng() < 0.5 ? -1 : 1;
    const x = riverX(z) + side * (GRASS_RIVER_CLEAR + 1 + rng() * 14);
    const c = ground(x, z, { slope: 0.8, river: GRASS_RIVER_CLEAR });
    if (!c) continue;
    const n = 5 + Math.floor(rng() * 6);
    for (let j = 0; j < n; j++) {
      const p = ground(c.x + (rng() - 0.5) * 7, c.z + (rng() - 0.5) * 7, { slope: 0.8, river: GRASS_RIVER_CLEAR });
      if (p) tallPts.push(p);
    }
  }

  const reedPts = [];
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * TAU + rng() * 0.3, r = SWAMP_R + 5 + rng() * 35;
    const p = ground(SWAMP.x + Math.cos(a) * r, SWAMP.z + Math.sin(a) * r, { river: 20, swampPad: 3 });
    if (p) reedPts.push(p);
  }

  const flowerPts = [[], [], []];
  for (let i = 0; i < 16; i++) {
    const a = rng() * TAU, r = Math.sqrt(rng()) * 120;
    const c = ground(VIEW.x + Math.cos(a) * r, VIEW.z + Math.sin(a) * r, { slope: 0.4, river: 16 });
    if (!c) continue;
    const main = Math.floor(rng() * 3);
    const n = 28 + Math.floor(rng() * 18);
    for (let j = 0; j < n; j++) {
      const a2 = rng() * TAU, r2 = Math.sqrt(rng()) * 4.5;
      const p = ground(c.x + Math.cos(a2) * r2, c.z + Math.sin(a2) * r2, { slope: 0.45, river: 14 });
      if (p) flowerPts[rng() < 0.75 ? main : Math.floor(rng() * 3)].push(p);
    }
  }

  // ---- instancing helpers -------------------------------------------------
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const tmpP = new V3(), tmpS = new V3();
  const tmpCol = new THREE.Color();

  // one transform set per instance group, shared by a tree's trunk and crown
  function makeTransforms(pts, { min, max, sink = 0, squash = 0.2 }) {
    const n = pts.length;
    const base = new Float32Array(n * 16);
    const sc = new Float32Array(n), shade = new Float32Array(n), jit = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const s = min + rng() * (max - min);
      const sxz = s * (1 + (rng() - 0.5) * squash);
      tmpQ.setFromEuler(tmpE.set(0, rng() * TAU, 0));
      tmpM.compose(tmpP.set(p.x, p.h - sink * s, p.z), tmpQ, tmpS.set(sxz, s, sxz));
      tmpM.toArray(base, i * 16);
      sc[i] = s;
      shade[i] = 0.86 + rng() * 0.26;
      jit[i] = rng();
    }
    return { pts, n, base, sc, shade, jit };
  }

  function buildMesh(geo, mat, tf, { swayHeight, amp, cast, whiteOpts, flutter }) {
    const mesh = new THREE.InstancedMesh(geo, mat, tf.n);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    const swB = new Float32Array(tf.n), swT = new Float32Array(tf.n);
    for (let i = 0; i < tf.n; i++) {
      tmpM.fromArray(tf.base, i * 16);
      mesh.setMatrixAt(i, tmpM);
      mesh.setColorAt(i, tmpCol.setRGB(tf.shade[i], tf.shade[i], tf.shade[i]));
      swB[i] = tf.pts[i].h;
      swT[i] = tf.pts[i].h + swayHeight * tf.sc[i];
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    geo.setAttribute('aSwayBase', new THREE.InstancedBufferAttribute(swB, 1));
    geo.setAttribute('aSwayTop', new THREE.InstancedBufferAttribute(swT, 1));
    if (whiteOpts) applyWhite(mesh, whiteOpts); else applyWhite(mesh);
    applySway(mesh, amp, flutter);
    group.add(mesh);
    return mesh;
  }

  const stdMat = (extra = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, ...extra });

  // ---- trees --------------------------------------------------------------
  const plants = [];     // { kind, trunk, foliage, tf, canopyY, deciduous }
  for (const [kind, info] of Object.entries(KINDS)) {
    const pts = placed[kind];
    if (!pts.length) continue;
    const buckets = info.variants.map(() => []);
    pts.forEach((p) => buckets[Math.floor(rng() * buckets.length)].push(p));
    info.variants.forEach((v, vi) => {
      const list = buckets[vi];
      if (!list.length) return;
      const tf = makeTransforms(list, { min: info.scale[0], max: info.scale[1], sink: 0.1 });
      const opts = { swayHeight: v.height, amp: kind === 'bush' ? 0.25 : 0.9, cast: kind !== 'bush' };
      const trunk = v.wood ? buildMesh(v.wood, stdMat(), tf, opts) : null;
      const foliage = v.leaves ? buildMesh(v.leaves, stdMat({ roughness: 0.85 }), tf, { ...opts, flutter: 0.025 }) : null;
      plants.push({ kind, tint: info.tint, deciduous: info.deciduous, trunk, foliage, tf, canopyY: v.canopyY });
    });
  }

  // ---- ground cover -------------------------------------------------------
  const grassMat = () => new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1 });
  const grassTf = makeTransforms(grassPts, { min: 0.8, max: 1.5, sink: 0.02, squash: 0.5 });
  const grassMesh = buildMesh(
    grassGeo(101, { blades: 10, hMin: 0.3, hMax: 0.75, spread: 0.45, wBase: 0.085, dry: 0.08 }),
    grassMat(), grassTf, { swayHeight: 0.8, amp: 0.35, cast: false, whiteOpts: { slope: true } }
  );
  const tallTf = makeTransforms(tallPts, { min: 0.9, max: 1.5, sink: 0.02, squash: 0.5 });
  const tallMesh = buildMesh(
    grassGeo(102, { blades: 8, hMin: 0.9, hMax: 1.5, spread: 0.55, wBase: 0.1, dry: 0.35 }),
    grassMat(), tallTf, { swayHeight: 1.5, amp: 0.45, cast: false, whiteOpts: { slope: true } }
  );
  const reedTf = makeTransforms(reedPts, { min: 0.9, max: 1.5, sink: 0.02, squash: 0.4 });
  const reedMesh = buildMesh(
    grassGeo(103, { blades: 7, hMin: 1.1, hMax: 1.9, spread: 0.3, wBase: 0.055, light: new THREE.Color(0x6a8a4a), dark: new THREE.Color(0x4a6234) }),
    grassMat(), reedTf, { swayHeight: 1.9, amp: 0.4, cast: true, whiteOpts: { slope: true } }
  );

  // ferns crowding the damp ground around the pool, cliff and upper stream
  const fernPts = [];
  for (let i = 0; i < 2500 && fernPts.length < 260; i++) {
    const s = 8 + rng() * 40, w = (rng() - 0.5) * 40;
    const x = riverX(waterfallPool.z) + waterfallPool.side * s, z = waterfallPool.z + w;
    if (inWaterfallWater(x, z) || slopeSteep(x, z, 0.9) || Math.abs(x - riverX(z)) < 11) continue;
    const h = height(x, z);
    if (h > -1) fernPts.push({ x, z, h });
  }
  let fernMesh = null;
  if (fernPts.length) {
    const fernTf = makeTransforms(fernPts, { min: 0.6, max: 1.4, sink: 0.03, squash: 0.3 });
    fernMesh = buildMesh(fernGeo(104), grassMat(), fernTf,
      { swayHeight: 0.8, amp: 0.2, flutter: 0.012, cast: false, whiteOpts: { slope: true } });
  }

  // flowers: one mesh per colour; hidden outside spring / summer and under snow
  const flowerMeshes = [];
  [0xf4f1e8, 0xf2d03b, 0xb06ad4].forEach((hex, i) => {
    if (!flowerPts[i].length) return;
    const tf = makeTransforms(flowerPts[i], { min: 0.9, max: 1.5, sink: 0.02, squash: 0.2 });
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 });
    const geo = flowerGeo(new THREE.Color(hex));
    const mesh = new THREE.InstancedMesh(geo, mat, tf.n);
    const swB = new Float32Array(tf.n), swT = new Float32Array(tf.n);
    for (let k = 0; k < tf.n; k++) {
      tmpM.fromArray(tf.base, k * 16);
      mesh.setMatrixAt(k, tmpM);
      swB[k] = tf.pts[k].h;
      swT[k] = tf.pts[k].h + 0.6 * tf.sc[k];
    }
    mesh.instanceMatrix.needsUpdate = true;
    geo.setAttribute('aSwayBase', new THREE.InstancedBufferAttribute(swB, 1));
    geo.setAttribute('aSwayTop', new THREE.InstancedBufferAttribute(swT, 1));
    applySway(mesh, 0.4);
    group.add(mesh);
    flowerMeshes.push(mesh);
  });

  // ---- falling leaves (autumn) -------------------------------------------
  const FALLING = 60;
  const leafGeo = new THREE.PlaneGeometry(0.22, 0.3);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.9 });
  const falling = new THREE.InstancedMesh(leafGeo, leafMat, FALLING);
  falling.frustumCulled = false;
  const L = { x: new Float32Array(FALLING), y: new Float32Array(FALLING), z: new Float32Array(FALLING),
    v: new Float32Array(FALLING), ph: new Float32Array(FALLING), s: new Float32Array(FALLING) };
  const leafColors = [0xb5651d, 0xc98a2b, 0xa8452a, 0xd2a43a];
  const spawnLeaf = (i, anywhere) => {
    const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 150;
    L.x[i] = VIEW.x + Math.cos(a) * r;
    L.z[i] = VIEW.z + Math.sin(a) * r;
    L.y[i] = anywhere ? height(L.x[i], L.z[i]) + 2 + Math.random() * 25 : height(L.x[i], L.z[i]) + 22 + Math.random() * 10;
    L.v[i] = 0.8 + Math.random() * 0.9;
    L.ph[i] = Math.random() * TAU;
    L.s[i] = 0.7 + Math.random() * 0.8;
  };
  for (let i = 0; i < FALLING; i++) {
    spawnLeaf(i, true);
    falling.setColorAt(i, tmpCol.setHex(leafColors[i % leafColors.length]));
  }
  falling.instanceColor.needsUpdate = true;
  falling.visible = false;
  group.add(falling);

  scene.add(group);

  // ---- state for update ---------------------------------------------------
  const bareFor = (s) => (s === 'winter' ? 1 : s === 'autumn' ? 0.6 : s === 'spring' ? 0.3 : 0);
  let curBare = bareFor(state.season);
  let lastBare = -1;
  const cur = {
    grass: SEASON_COL[state.season]?.grass.clone() ?? SEASON_COL.spring.grass.clone(),
    broadleaf: SEASON_COL[state.season]?.broadleaf.clone() ?? SEASON_COL.spring.broadleaf.clone(),
    pine: SEASON_COL[state.season]?.pine.clone() ?? SEASON_COL.spring.pine.clone(),
  };
  let clock = 0;
  const windDir = new THREE.Vector2();
  const dummy = new THREE.Object3D();
  const sMat = new THREE.Matrix4(), tA = new THREE.Matrix4(), tB = new THREE.Matrix4(), tC = new THREE.Matrix4();

  // crown thickness per tree: shrinks about the crown's own centre, and every
  // tree sheds at a slightly different moment
  function applyLeaves(force) {
    if (!force && Math.abs(curBare - lastBare) < 0.003) return;
    lastBare = curBare;
    const Lf = 1 - curBare;
    const spread = 4 * Lf * (1 - Lf);
    for (const pl of plants) {
      if (!pl.deciduous || !pl.foliage) continue;
      const { tf, foliage, canopyY } = pl;
      for (let i = 0; i < tf.n; i++) {
        const Li = clamp(Lf + (tf.jit[i] - 0.5) * 0.5 * spread, 0, 1);
        const s = Math.max(smoothstep(Li, 0, 0.25) * (0.55 + 0.45 * Li), 0.0001);
        sMat.fromArray(tf.base, i * 16);
        tA.makeTranslation(0, canopyY, 0);
        tB.makeScale(s, s, s);
        tC.makeTranslation(0, -canopyY, 0);
        sMat.multiply(tA.multiply(tB).multiply(tC));
        foliage.setMatrixAt(i, sMat);
      }
      foliage.instanceMatrix.needsUpdate = true;
      foliage.visible = curBare < 0.995;
    }
  }
  applyLeaves(true);

  const coverMeshes = [grassMesh, tallMesh, reedMesh, ...(fernMesh ? [fernMesh] : [])];
  const swayMeshes = [...coverMeshes, ...flowerMeshes];
  const whiteMeshes = [...coverMeshes];
  for (const pl of plants) {
    if (pl.trunk) { swayMeshes.push(pl.trunk); whiteMeshes.push(pl.trunk); }
    if (pl.foliage) { swayMeshes.push(pl.foliage); whiteMeshes.push(pl.foliage); }
  }

  const counts = {
    pine: placed.pine.length, broadleaf: placed.broadleaf.length, birch: placed.birch.length,
    dead: placed.dead.length, bush: placed.bush.length,
    ferns: fernPts.length, grass: grassPts.length, tallGrass: tallPts.length, reeds: reedPts.length,
    flowers: flowerPts.reduce((a, b) => a + b.length, 0),
  };

  return {
    group,
    counts,
    update(dt) {
      clock += dt;
      const w = state.wind;
      const speed = clamp(w.speed, 0, 20);
      windDir.set(Math.sin(w.direction), Math.cos(w.direction));

      for (const m of swayMeshes) {
        const u = m.userData.swayUniforms;
        if (u) {
          u.uTime.value = clock;
          u.uWindSpeed.value = speed * 0.06;
          u.uWindDir.value.copy(windDir);
        }
      }

      // ---- seasonal colour --------------------------------------------------
      const season = state.season;
      const target = SEASON_COL[season] ?? SEASON_COL.spring;
      const blend = Math.min(dt * 1.5, 1);
      cur.grass.lerp(target.grass, blend);
      cur.broadleaf.lerp(target.broadleaf, blend);
      cur.pine.lerp(target.pine, blend);

      curBare += (bareFor(season) - curBare) * Math.min(dt * 0.6, 1);
      applyLeaves(false);

      // ---- snow ---------------------------------------------------------------
      const snow = smoothstep(state.snowDepth, 0, 1.2);
      for (const m of whiteMeshes) {
        const u = m.userData.whiteUniform;
        if (u) u.value = snow;
      }

      // ---- tints ----------------------------------------------------------------
      for (const m of coverMeshes) {
        const u = m.userData.tintUniform;
        if (u) u.value.copy(cur.grass);
      }
      for (const pl of plants) {
        const tu = pl.trunk && pl.trunk.userData.tintUniform;
        if (tu) tu.value.copy(pl.tint === 'pine' ? cur.pine : pl.tint === 'broadleaf' ? cur.broadleaf : DEAD);
        const fu = pl.foliage && pl.foliage.userData.tintUniform;
        if (fu) fu.value.copy(pl.tint === 'pine' ? cur.pine : cur.broadleaf);
      }

      // flowers bloom in spring and summer, never under snow
      const bloom = (season === 'spring' || season === 'summer') && snow < 0.15;
      for (const m of flowerMeshes) m.visible = bloom;

      // ---- falling leaves -------------------------------------------------------
      const autumn = season === 'autumn';
      falling.visible = autumn;
      if (autumn) {
        for (let i = 0; i < FALLING; i++) {
          L.y[i] -= L.v[i] * dt;
          L.x[i] += (Math.sin(clock * 0.9 + L.ph[i]) * 0.8 + windDir.x * speed * 0.15) * dt;
          L.z[i] += (Math.cos(clock * 0.7 + L.ph[i]) * 0.8 + windDir.y * speed * 0.15) * dt;
          if (L.y[i] < height(L.x[i], L.z[i]) + 0.1) spawnLeaf(i, false);
          dummy.position.set(L.x[i], L.y[i], L.z[i]);
          dummy.rotation.set(clock * 1.3 + L.ph[i], clock * 0.8 + L.ph[i] * 2, clock * 1.7 + L.ph[i]);
          dummy.scale.setScalar(L.s[i]);
          dummy.updateMatrix();
          falling.setMatrixAt(i, dummy.matrix);
        }
        falling.instanceMatrix.needsUpdate = true;
      }
    },
  };
}