import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { height } from './terrain.js';
import { state } from './state.js';
import { daylight, weatherPresence } from './birdlife.js';

// ---- Step 7: birds (v2) ----------------------------------------------------
// Five species with their own size, wing shape, colour, flight style and
// behaviour. Birds travel in loose flocks (or alone) that wander to random
// places across the whole valley, so nothing orbits one spot any more.
// They climb over hills, bank into turns, and land / leave gradually in
// storms, at night and in winter.

const CENTER = { x: 0, z: -20 }; // middle of the area birds roam
const ROAM = 210;                // roam radius: raise if you want them further out
const KEEP_APART = 60;           // distance flocks try to keep from each other

const SPECIES = [
  { name: 'finch',   groups: [7, 5],    len: 1.3, span: 2.2, chord: 1.0,
    colors: [0x8a6b4a, 0x7a5a40, 0xb39a3c, 0x9a5a3a],
    style: 'bound', rate: 12, speed: [9, 12],  agl: [5, 16],  turn: 2.2, spread: 7,
    flapT: [0.3, 0.6], glideT: [0.2, 0.45], winter: 0.5 },
  { name: 'swallow', groups: [4, 4],    len: 1.5, span: 3.4, chord: 0.7,
    colors: [0x2c4468, 0x34506e],
    style: 'flap',  rate: 8,  speed: [13, 17], agl: [3, 10],  turn: 2.6, spread: 10,
    flapT: [3, 6],   glideT: [0.6, 1.4],  winter: 0 },
  { name: 'crow',    groups: [3, 3, 2], len: 2.6, span: 5.2, chord: 1.05,
    colors: [0x1d1d22, 0x25252b],
    style: 'flap',  rate: 4.5, speed: [9, 12], agl: [8, 22],  turn: 1.2, spread: 12,
    flapT: [3, 7],   glideT: [0.8, 2.5],  winter: 1 },
  { name: 'gull',    groups: [3, 2, 1], len: 2.4, span: 6.2, chord: 0.75,
    colors: [0xf1f1ee, 0xe4e6e8],
    style: 'flap',  rate: 3.2, speed: [8, 11], agl: [10, 26], turn: 0.9, spread: 14,
    flapT: [2, 4],   glideT: [2, 6],      winter: 0.6 },
  { name: 'hawk',    groups: [1, 1, 1, 1], len: 2.9, span: 7.8, chord: 1.3,
    colors: [0x8b5d33, 0x7a5230],
    style: 'soar',  rate: 3,  speed: [6, 8],   agl: [22, 40], turn: 0.3, spread: 2,
    flapT: [1.5, 3], glideT: [9, 18],     winter: 1 },
];

const COUNT = SPECIES.reduce((n, s) => n + s.groups.reduce((a, b) => a + b, 0), 0);

const FLOCKS = SPECIES.reduce((n, s) => n + s.groups.length, 0);
const TAU = Math.PI * 2;
const BASE_LEN = 1.36; // tail tip to beak tip of the unit bird geometry
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrapPi = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

// ---------------------------------------------------------------------------
// Geometry. Local frame: +X = forward (beak), +Y = up, +Z = right wing.
// Wing tip is at |z| = 1; per-instance scale/shape adapts it to each species.
// Extra attributes: aSpan (0 on body, 0..1 along the wing) and a vertex
// 'color' shade (dark back, light belly, darker wing tips).
// ---------------------------------------------------------------------------
function finishPart(geo, spanOf, shadeOf) {
  if (geo.index) geo = geo.toNonIndexed();
  geo.deleteAttribute('uv');
  const p = geo.attributes.position;
  const n = p.count;
  const span = new Float32Array(n);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const s = spanOf(x, y, z);
    const k = shadeOf(x, y, z, s);
    span[i] = s;
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
  }
  geo.setAttribute('aSpan', new THREE.BufferAttribute(span, 1));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function flatGeometry(verts) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.computeVertexNormals();
  return g;
}

function buildWing(sign) {
  const N = 8;
  const lead = (t) => 0.17 - 0.10 * t - 0.25 * t * t;                       // swept leading edge
  const trail = (t, i) => -0.26 - 0.08 * t - (t > 0.7 && i % 2 ? 0.035 : 0); // feathered trailing edge
  const rings = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    rings.push([[lead(t), 0.02, sign * t], [trail(t, i), 0.02, sign * t]]);
  }
  const tip = [(lead(1) + trail(1, N)) / 2 - 0.02, 0.02, sign * 1.06];
  const v = [];
  const push = (...pts) => pts.forEach((p) => v.push(p[0], p[1], p[2]));
  for (let i = 0; i < N; i++) {
    const [L0, T0] = rings[i], [L1, T1] = rings[i + 1];
    push(L0, T0, L1, T0, T1, L1);
  }
  push(rings[N][0], rings[N][1], tip);
  return finishPart(
    flatGeometry(v),
    (x, y, z) => Math.abs(z),
    (x, y, z, s) => 0.95 - 0.4 * s * s
  );
}

function buildBirdGeometry() {
  // body: tapered spindle
  const body = new THREE.SphereGeometry(1, 16, 12);
  body.scale(0.40, 0.13, 0.13);
  {
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = p.getX(i) / 0.40;
      if (t < 0) {
        const k = 1 + 0.55 * t;
        p.setY(i, p.getY(i) * k);
        p.setZ(i, p.getZ(i) * k);
      }
    }
    body.computeVertexNormals();
  }
  const bodyG = finishPart(body, () => 0, (x, y) => 0.82 - 0.22 * clamp(y / 0.13, -1, 1));

  // head + beak
  const head = new THREE.SphereGeometry(1, 12, 10);
  head.scale(0.10, 0.095, 0.09);
  head.translate(0.41, 0.03, 0);
  const headG = finishPart(head, () => 0, () => 0.7);

  const beak = new THREE.ConeGeometry(0.035, 0.16, 6);
  beak.rotateZ(-Math.PI * 0.5); // tip now points +X
  beak.translate(0.58, 0.02, 0);
  const beakG = finishPart(beak, () => 0, () => 0.4);

  // forked tail fan
  const A = [-0.30, -0.005, -0.035], B = [-0.30, -0.005, 0.035];
  const C = [-0.70, -0.005, 0.15], D = [-0.64, -0.005, 0], E = [-0.70, -0.005, -0.15];
  const tv = [];
  [A, B, D, B, C, D, A, D, E].forEach((p) => tv.push(p[0], p[1], p[2]));
  const tailG = finishPart(flatGeometry(tv), () => 0, () => 0.7);

  const geo = mergeGeometries([bodyG, headG, beakG, tailG, buildWing(1), buildWing(-1)]);
  return geo;
}

// ---------------------------------------------------------------------------
export function createBirds(scene) {
  const geo = buildBirdGeometry();

  // per-instance: wing phase / flap amplitude / fold, and wing shape
  const fx = new Float32Array(COUNT * 3);
  const shape = new Float32Array(COUNT * 2);
  const fxAttr = new THREE.InstancedBufferAttribute(fx, 3);
  fxAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aFx', fxAttr);
  geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 2));

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute float aSpan;\nattribute vec3 aFx;\nattribute vec2 aShape;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float wm = smoothstep(0.0, 0.12, aSpan);
        // species wingspan / chord
        transformed.z *= mix(1.0, aShape.x, wm);
        transformed.x = mix(transformed.x, -0.08 + (transformed.x + 0.08) * aShape.y, wm);
        // flapping: outer wing lags behind the shoulder; slight dihedral when gliding
        float stroke = sin(aFx.x - aSpan * 1.4) * aFx.y;
        float lift = (stroke * 0.85 + (1.0 - aFx.y) * 0.14) * aSpan * (0.4 + 0.6 * aSpan);
        transformed.y += lift * aShape.x * wm;
        // wings shorten on the stroke and tuck in when folded
        transformed.z *= 1.0 - 0.22 * abs(stroke) * wm;
        transformed.z *= 1.0 - 0.8 * aFx.z * wm;`
      );
  };

  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // ---- flocks and birds ----------------------------------------------------
  const groups = [];
  const birds = [];
  const levels = SPECIES.map(() => 1); // 0..1 share of each species currently out

  // Distance from a point to the nearest other flock, or to where it is heading
  function crowding(g, x, z) {
    let nearest = Infinity;
    for (const o of groups) {
      if (o === g) continue;
      nearest = Math.min(nearest, Math.hypot(o.x - x, o.z - z), Math.hypot(o.tx - x, o.tz - z));
    }
    return nearest;
  }

  // Try several random places and head for the emptiest one
  function pickTarget(g) {
    const sp = g.sp;
    let best = -Infinity;
    for (let tries = 0; tries < 12; tries++) {
      const a = rand(0, TAU);
      const r = ROAM * 0.92 * Math.sqrt(Math.random());
      const x = CENTER.x + Math.cos(a) * r;
      const z = CENTER.z + Math.sin(a) * r;
      const score = Math.min(crowding(g, x, z), 150)
        - (Math.hypot(x - g.x, z - g.z) < 60 ? 100 : 0) + rand(0, 30);
      if (score > best) { best = score; g.tx = x; g.tz = z; }
    }
    g.timer = rand(14, 28);
    g.agl = rand(sp.agl[0], sp.agl[1]);
    g.speed = rand(sp.speed[0], sp.speed[1]);
  }

  let idx = 0;
  SPECIES.forEach((sp, si) => {
    const total = sp.groups.reduce((a, b) => a + b, 0);
    const thresholds = Array.from({ length: total }, (_, i) => (i + 0.5) / total)
      .sort(() => Math.random() - 0.5);
    let k = 0;
    sp.groups.forEach((size) => {
      // golden-angle spiral: starting places are spread evenly over the area
      const n = groups.length;
      const a = n * 2.39996, r = ROAM * 0.9 * Math.sqrt((n + 0.5) / FLOCKS);
      const g = {
        sp, members: [], mode: 'travel', dir: 1, timer: 0,
        x: CENTER.x + Math.cos(a) * r, z: CENTER.z + Math.sin(a) * r,
        theta: rand(0, TAU), speed: 0, agl: 0, tx: 0, tz: 0,
      };
      pickTarget(g);
      groups.push(g);

      for (let m = 0; m < size; m++) {
        const scale = (sp.len / BASE_LEN) * rand(0.9, 1.1);
        const b = {
          sp, si, g, i: idx, scale,
          threshold: thresholds[k++],
          x: g.x + rand(-sp.spread, sp.spread),
          z: g.z + rand(-sp.spread, sp.spread),
          y: 0, theta: g.theta, speed: g.speed, vy: 0, omega: 0, bank: 0, pitch: 0,
          phase: rand(0, TAU), amp: 1, fold: 0, flapping: Math.random() < 0.6,
          ft: rand(0.2, 2), rv: rand(0.9, 1.1), sv: rand(0.94, 1.06),
          oa: rand(0, TAU), ow: rand(-0.4, 0.4) || 0.2,
          or: size > 1 ? rand(1, sp.spread) : rand(0, 2),
          dy: rand(-3, 4), ph: rand(0, TAU), active: 0,
        };
        b.y = height(b.x, b.z) + g.agl + b.dy;
        g.members.push(b);
        birds.push(b);

        shape[idx * 2] = (sp.span * BASE_LEN) / (2 * sp.len); // span multiplier
        shape[idx * 2 + 1] = sp.chord;                         // chord multiplier
        color.setHex(sp.colors[Math.floor(Math.random() * sp.colors.length)]);
        color.offsetHSL(0, 0, rand(-0.04, 0.04));
        mesh.setColorAt(idx, color);
        idx++;
      }
    });
  });
  mesh.instanceColor.needsUpdate = true;
  geo.attributes.aShape.needsUpdate = true;

  let clock = 0;

  function update(dt) {
    dt = Math.min(dt, 0.05);
    clock += dt;

    // ---- which species are out right now ------------------------------------
    const winter = state.season === 'winter';
    const light = daylight(state.hour);
    SPECIES.forEach((sp, si) => {
      const season = winter ? sp.winter : 1;
      const t = season * light * weatherPresence(sp.name, state);
      levels[si] += (t - levels[si]) * dt * 0.3;
    });

    // ---- wind drift ----------------------------------------------------------
    const w = state.wind;
    const wmag = Math.min(w.speed * 0.05, 3);
    const windX = Math.sin(w.direction) * wmag;
    const windZ = Math.cos(w.direction) * wmag;

    // ---- flock leaders: wander to random places, hawks circle on thermals ----
    for (const g of groups) {
      const sp = g.sp;
      g.timer -= dt;
      if (g.mode === 'circle') {
        g.theta += g.dir * sp.turn * dt;
        if (g.timer <= 0) { g.mode = 'travel'; pickTarget(g); }
      } else {
        const dx = g.tx - g.x, dz = g.tz - g.z;
        const dist = Math.hypot(dx, dz);
        const arrive = Math.max(14, (g.speed / sp.turn) * 1.3);
        if (dist < arrive || g.timer <= 0) {
          if (sp.style === 'soar') {
            g.mode = 'circle';
            g.timer = rand(14, 26);
            g.dir = Math.random() < 0.5 ? 1 : -1;
            g.agl = rand(sp.agl[0], sp.agl[1]);
          } else {
            pickTarget(g);
          }
        } else {
          const diff = wrapPi(Math.atan2(dz, dx) - g.theta);
          const m = sp.turn * dt;
          g.theta += clamp(diff, -m, m);
        }
      }
      // veer away from a flock that comes too close
      for (const o of groups) {
        if (o === g) continue;
        const ax = g.x - o.x, az = g.z - o.z;
        const d = Math.hypot(ax, az);
        if (d >= KEEP_APART) continue;
        const away = wrapPi(Math.atan2(az, ax) - g.theta);
        const m = sp.turn * 2.5 * (1 - d / KEEP_APART) * dt;
        g.theta += clamp(away, -m, m);
      }

      // soft boundary: turn back toward the middle
      const rx = g.x - CENTER.x, rz = g.z - CENTER.z;
      if (Math.hypot(rx, rz) > ROAM) {
        const diff = wrapPi(Math.atan2(-rz, -rx) - g.theta);
        const m = sp.turn * 1.5 * dt;
        g.theta += clamp(diff, -m, m);
      }
      g.x += Math.cos(g.theta) * g.speed * dt;
      g.z += Math.sin(g.theta) * g.speed * dt;
    }

    // ---- individual birds ----------------------------------------------------
    for (const b of birds) {
      const sp = b.sp, g = b.g;

      // arrive / leave gradually
      const goal = levels[b.si] > b.threshold ? 1 : 0;
      b.active = clamp(b.active + (goal - b.active) * dt * 0.5, 0, 1);

      // wandering slot around the flock leader
      b.oa += b.ow * dt;
      const sx = g.x + Math.cos(b.oa) * b.or;
      const sz = g.z + Math.sin(b.oa) * b.or;
      const ex = sx - b.x, ez = sz - b.z;
      const ed = Math.hypot(ex, ez) || 0.001;
      const wgt = clamp(ed / 8, 0, 1);
      let vx = (ex / ed) * wgt + Math.cos(g.theta) * (1 - wgt);
      let vz = (ez / ed) * wgt + Math.sin(g.theta) * (1 - wgt);

      // keep apart from flock mates
      const sepD = sp.len * 2.5;
      for (const o of g.members) {
        if (o === b) continue;
        const dx = b.x - o.x, dz = b.z - o.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < sepD * sepD && d2 > 1e-4) {
          const d = Math.sqrt(d2);
          const f = (1 - d / sepD) / d;
          vx += dx * f * 1.8;
          vz += dz * f * 1.8;
        }
      }

      // steering with a limited turn rate
      const diff = wrapPi(Math.atan2(vz, vx) - b.theta);
      const maxW = sp.turn * 1.6;
      const omega = clamp(diff * 3, -maxW, maxW);
      b.omega += (omega - b.omega) * Math.min(1, dt * 6);
      b.theta += b.omega * dt;

      // speed: match the leader, catch up when behind, ease off when leaving
      const along = ex * Math.cos(b.theta) + ez * Math.sin(b.theta);
      const wantSpeed =
        (g.speed * b.sv + clamp(along * 0.7, -g.speed * 0.4, g.speed * 0.6)) *
        (0.5 + 0.5 * b.active);
      b.speed += (wantSpeed - b.speed) * Math.min(1, dt * 2);

      b.x += (Math.cos(b.theta) * b.speed + windX) * dt;
      b.z += (Math.sin(b.theta) * b.speed + windZ) * dt;

      // altitude: follow the terrain, look ahead so they rise over hills
      const look = b.speed * 1.4;
      const ground = Math.max(
        height(b.x, b.z),
        height(b.x + Math.cos(b.theta) * look, b.z + Math.sin(b.theta) * look)
      );
      const agl = (g.agl + b.dy + Math.sin(clock * 0.6 + b.ph) * 1.5) * (0.12 + 0.88 * b.active);
      const targetY = ground + Math.max(agl, 1.2);
      const vyT = clamp((targetY - b.y) * 0.9, -b.speed * 0.35, b.speed * 0.5);
      b.vy += (vyT - b.vy) * Math.min(1, dt * 2.5);
      b.y += b.vy * dt;
      const floor = height(b.x, b.z) + 0.8;
      if (b.y < floor) b.y = floor;

      // pitch follows climb, bank follows the turn
      const hs = Math.max(b.speed, 0.1);
      b.pitch += (clamp(Math.atan2(b.vy, hs), -0.7, 0.7) - b.pitch) * Math.min(1, dt * 4);
      b.bank += (clamp(Math.atan((b.omega * hs) / 8), -0.85, 0.85) - b.bank) * Math.min(1, dt * 4);

      // wing behaviour per species style
      b.ft -= dt;
      if (b.ft <= 0) {
        b.flapping = !b.flapping;
        b.ft = b.flapping ? rand(sp.flapT[0], sp.flapT[1]) : rand(sp.glideT[0], sp.glideT[1]);
      }
      const flap = b.flapping || b.vy > b.speed * 0.22; // always flap when climbing
      let ampT, foldT = 0;
      if (sp.style === 'bound')      { ampT = flap ? 1 : 0;      foldT = flap ? 0 : 0.8; } // flap, tuck, flap
      else if (sp.style === 'soar')  { ampT = flap ? 0.75 : 0.03; }                         // mostly soaring
      else                           { ampT = flap ? 1 : 0.05; }                            // flap and glide
      b.amp += (ampT - b.amp) * Math.min(1, dt * (flap ? 10 : 3));
      b.fold += (foldT - b.fold) * Math.min(1, dt * 12);
      b.phase = (b.phase + sp.rate * b.rv * (0.4 + 0.6 * b.amp) * dt * TAU) % TAU;

      // write instance
      const bob = Math.sin(b.phase) * 0.05 * sp.len * b.amp;
      const vis = smooth(0, 0.4, b.active);
      dummy.position.set(b.x, b.y + bob, b.z);
      dummy.rotation.set(b.bank, -b.theta, b.pitch, 'YZX');
      dummy.scale.setScalar(Math.max(b.scale * vis, 0.001));
      dummy.updateMatrix();
      mesh.setMatrixAt(b.i, dummy.matrix);

      fx[b.i * 3] = b.phase;
      fx[b.i * 3 + 1] = b.amp;
      fx[b.i * 3 + 2] = b.fold;
    }

    mesh.instanceMatrix.needsUpdate = true;
    fxAttr.needsUpdate = true;
  }

  const api = { mesh, update };
  update(0.016); // place everything before the first frame
  return api;
}