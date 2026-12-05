import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { height, riverX } from './terrain.js';
import { state } from './state.js';
import { daylight } from './birdlife.js';

// ---- Dinosaurs ---------------------------------------------------------------
// Walkers: 2 Brachiosaurus-style Sauropods, 2 Triceratops, 1 Tyrannosaurus rex.
// Flyers:  3 Pteranodons.
//
// Built with continuous lofted anatomical meshes (cross-section rings along
// organic spines) + vertex-deformed necks/tails + multi-jointed limbs with
// overlapping muscle/joint capsules so there are no primitive gaps or blockiness.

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
// Procedural Skin, Osteoderm & Membrane Textures
// ---------------------------------------------------------------------------
function createSkinTextures() {
  const size = 1024;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d');

  cCtx.fillStyle = '#cfcfcf';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#555555';
  bCtx.fillRect(0, 0, size, size);

  // Fine pebble scales + larger osteoderm tubercles + skin creases
  const grid = 64;
  const step = size / grid;
  for (let y = -1; y <= grid; y++) {
    const shift = (Math.abs(y) % 2) * step * 0.5;
    for (let x = -1; x <= grid; x++) {
      const n1 = hash(x * 19.1 + y * 47.7);
      const n2 = hash(x * 53.3 + y * 13.9);
      const cx = x * step + shift + (n1 - 0.5) * step * 0.35;
      const cy = y * step + (n2 - 0.5) * step * 0.35;
      const isOsteoderm = n1 > 0.88;
      const rx = step * (isOsteoderm ? 0.62 : 0.44 + n2 * 0.14);
      const ry = step * (isOsteoderm ? 0.58 : 0.42 + n1 * 0.14);

      const lum = Math.floor(isOsteoderm ? 225 : 170 + n1 * 55);
      cCtx.fillStyle = `rgb(${lum},${lum},${lum})`;
      cCtx.beginPath();
      cCtx.ellipse(cx, cy, rx, ry, (n1 - 0.5) * 0.4, 0, TAU);
      cCtx.fill();

      cCtx.strokeStyle = 'rgba(30,26,20,0.42)';
      cCtx.lineWidth = isOsteoderm ? 1.6 : 1.0;
      cCtx.stroke();

      const peak = isOsteoderm ? 245 : Math.floor(140 + n2 * 85);
      const grad = bCtx.createRadialGradient(cx, cy, rx * 0.1, cx, cy, rx * 1.15);
      grad.addColorStop(0, `rgb(${peak},${peak},${peak})`);
      grad.addColorStop(0.75, 'rgb(95,95,95)');
      grad.addColorStop(1, 'rgb(35,35,35)');
      bCtx.fillStyle = grad;
      bCtx.beginPath();
      bCtx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
      bCtx.fill();
    }
  }

  // Layered natural pigment mottling: irregular patches break up the tiled look.
  for (let i = 0; i < 620; i++) {
    const x = hash(i * 7.31 + 2.1) * size;
    const y = hash(i * 13.17 + 8.4) * size;
    const r = 2 + hash(i * 3.91) * 19;
    const alpha = 0.025 + hash(i * 9.73) * 0.075;
    cCtx.fillStyle = i % 3 === 0
      ? `rgba(48,42,31,${alpha})`
      : `rgba(238,224,190,${alpha * 0.8})`;
    cCtx.beginPath();
    cCtx.ellipse(x, y, r * (0.7 + hash(i) * 0.8), r * 0.45, hash(i + 1) * TAU, 0, TAU);
    cCtx.fill();
  }

  // Fine pores and small scale highlights give close-up surfaces a less plastic finish.
  for (let i = 0; i < 5200; i++) {
    const x = hash(i * 17.13 + 4) * size;
    const y = hash(i * 29.71 + 9) * size;
    const r = 0.35 + hash(i * 5.7) * 1.25;
    const a = 0.08 + hash(i * 11.9) * 0.2;
    cCtx.fillStyle = `rgba(35,31,25,${a})`;
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, TAU);
    cCtx.fill();
    bCtx.fillStyle = `rgba(25,25,25,${0.12 + a * 0.35})`;
    bCtx.fillRect(x, y, 1.2, 1.2);
  }

  // Subtle vertical skin fold wrinkles
  for (let i = 0; i < 42; i++) {
    const wx = hash(i * 11.3) * size;
    bCtx.strokeStyle = 'rgba(25,25,25,0.22)';
    bCtx.lineWidth = 2.5;
    bCtx.beginPath();
    bCtx.moveTo(wx, 0);
    bCtx.bezierCurveTo(
      wx + Math.sin(i) * 14,
      size * 0.33,
      wx - Math.cos(i) * 14,
      size * 0.66,
      wx,
      size
    );
    bCtx.stroke();
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(6, 4);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(6, 4);

  return { map, bumpMap };
}

function createMembraneTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#d6c8b4';
  ctx.fillRect(0, 0, size, size);

  // Actinofibrils (parallel stiffening fibers in pterosaur wing membranes)
  ctx.strokeStyle = 'rgba(75, 52, 36, 0.24)';
  for (let i = 0; i < 48; i++) {
    const y0 = (i / 47) * size;
    ctx.lineWidth = i % 4 === 0 ? 1.6 : 0.8;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    ctx.quadraticCurveTo(size * 0.5, y0 + Math.sin(i * 0.7) * 8, size, y0 + (hash(i) - 0.5) * 14);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const { map: skinMap, bumpMap: skinBump } = createSkinTextures();
const membraneTex = createMembraneTexture();

const matSolid = new THREE.MeshStandardMaterial({
  vertexColors: true,
  map: skinMap,
  bumpMap: skinBump,
  bumpScale: 0.12,
  roughness: 0.91,
  metalness: 0.01,
});

const matHorn = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.58,
  metalness: 0.0,
});

const matEye = new THREE.MeshStandardMaterial({
  color: 0xd99b26,
  roughness: 0.15,
  metalness: 0.1,
});

const matPupil = new THREE.MeshStandardMaterial({
  color: 0x0b0b0b,
  roughness: 0.1,
});

const matLid = new THREE.MeshStandardMaterial({ color: 0x3d3326, roughness: 0.9 });
const matGlint = new THREE.MeshBasicMaterial({ color: 0xfff6e0 });

const matWing = new THREE.MeshStandardMaterial({
  vertexColors: true,
  map: membraneTex,
  bumpMap: membraneTex,
  bumpScale: 0.025,
  roughness: 0.76,
  metalness: 0.01,
  side: THREE.DoubleSide,
});

// ---------------------------------------------------------------------------
// Continuous Lofted Anatomical Mesh Builder
// Creates a seamless, smooth, multi-station organic mesh along a 3D spine.
// Each station: { x, y, z, rx, ry, rz?, ridge?, bellyFlat? }
// ---------------------------------------------------------------------------
const SANDY = new THREE.Color(0xd8caa8);

// Catmull-Rom resampling of the cross-section stations for rounded silhouettes.
function refineStations(src, sub = 4) {
  const out = [];
  const keys = ['x', 'y', 'z', 'ry', 'rz', 'ridge', 'bellyFlat'];
  const get = (i, k) => {
    const st = src[clamp(i, 0, src.length - 1)];
    if (k === 'rz') return st.rz ?? st.ry;
    return st[k] ?? (k === 'bellyFlat' ? 0.15 : 0);
  };
  for (let i = 0; i < src.length - 1; i++) {
    for (let n = 0; n < sub; n++) {
      const t = n / sub;
      const o = {};
      for (const k of keys) {
        const p0 = get(i - 1, k), p1 = get(i, k), p2 = get(i + 1, k), p3 = get(i + 2, k);
        o[k] = 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
          (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
      }
      o.ry = Math.max(0.008, o.ry);
      o.rz = Math.max(0.008, o.rz);
      out.push(o);
    }
  }
  const last = src.length - 1;
  out.push(Object.fromEntries(keys.map((k) => [k, get(last, k)])));
  return out;
}

// Average normals across the UV seam so no crease shows along the back.
function weldSeam(geo, rings, cols) {
  const n = geo.attributes.normal;
  for (let i = 0; i < rings; i++) {
    const a = i * cols, b = a + cols - 1;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l);
    n.setXYZ(b, x / l, y / l, z / l);
  }
}

function buildLoftedMesh(rawStations, segs = 20, colorOpt = {}) {
  const stations = refineStations(rawStations);
  const radialSegs = Math.round(segs * 1.6);
  const {
    top = 0x6b7c54,
    belly = null,
    stripe = 0.25,
    stripeFreq = 2.0,
    speckle = 0.05,
    capStart = true,
    capEnd = true,
  } = colorOpt;

  const cTop = new THREE.Color(top);
  const cBelly = belly == null ? cTop.clone().lerp(SANDY, 0.52) : new THREE.Color(belly);

  const ringCount = stations.length;
  const cols = radialSegs + 1;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  // Compute cumulative length for clean UV mapping
  const arcLen = [0];
  for (let i = 1; i < ringCount; i++) {
    const dx = stations[i].x - stations[i - 1].x;
    const dy = stations[i].y - stations[i - 1].y;
    const dz = stations[i].z - stations[i - 1].z;
    arcLen.push(arcLen[i - 1] + Math.hypot(dx, dy, dz));
  }
  const totalLen = Math.max(arcLen[ringCount - 1], 0.001);

  const tmpColor = new THREE.Color();

  for (let i = 0; i < ringCount; i++) {
    const st = stations[i];
    // Estimate tangent for ring orientation
    const prev = stations[Math.max(0, i - 1)];
    const next = stations[Math.min(ringCount - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const tz = next.z - prev.z;
    const tLen = Math.hypot(tx, ty, tz) || 1;
    const fwd = new THREE.Vector3(tx / tLen, ty / tLen, tz / tLen);
    const worldUp = new THREE.Vector3(0, 1, 0);
    let right = new THREE.Vector3().crossVectors(fwd, worldUp);
    if (right.lengthSq() < 1e-5) right.set(0, 0, 1);
    right.normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();

    const uCoord = (arcLen[i] / totalLen) * 3.0;
    const ridgeH = st.ridge ?? 0;
    const bellyFlat = st.bellyFlat ?? 0.15;

    for (let j = 0; j <= radialSegs; j++) {
      const vFrac = j / radialSegs;
      const theta = vFrac * TAU; // 0 = top (+up), PI/2 = right, PI = bottom (-up)
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Organic cross-section shaping: flatter underside, pinched dorsal spine ridge
      let localUp = cosT * st.ry;
      if (cosT < 0) {
        localUp *= 1 - bellyFlat * Math.abs(cosT);
      } else if (ridgeH > 0) {
        const spinePinch = Math.pow(Math.max(0, cosT), 6);
        localUp += ridgeH * spinePinch;
      }

      // Slight lateral widening near lower flanks for muscular ribcage/belly volume
      const flankBulge = 1 + 0.08 * Math.sin(theta * 2) * (cosT < 0 ? 1 : 0);
      const localRight = sinT * st.rz * flankBulge;

      // Skin folds and muscle relief, scaled to the thickness of the body part.
      const a = arcLen[i];
      const fold = Math.sin(a * 11 + Math.sin(theta * 3) * 1.7) * 0.012 * smooth(-0.2, -0.9, cosT);
      const muscle = Math.sin(a * 3.7 + cosT * 4) * Math.sin(a * 1.9 - Math.abs(sinT) * 5) * 0.028;
      const relief = 1 + fold + muscle * Math.abs(sinT);
      const vx = st.x + (up.x * localUp + right.x * localRight) * relief;
      const vy = st.y + (up.y * localUp + right.y * localRight) * relief;
      const vz = st.z + (up.z * localUp + right.z * localRight) * relief;

      positions.push(vx, vy, vz);
      uvs.push(uCoord, vFrac * 2.0);

      // Countershading & pattern coloration
      const dorsalBlend = smooth(-0.45, 0.55, cosT);
      tmpColor.copy(cBelly).lerp(cTop, dorsalBlend);

      const jw = j % radialSegs;
      let k = 1 + (hash(i * 31.7 + jw * 13.1) - 0.5) * 2 * speckle;
      // Large irregular pigment blotches over the back and flanks.
      k *= 1 + Math.sin(st.x * 4.3 + Math.sin(theta * 5) * 2) * Math.sin(st.x * 2.1 + cosT * 7) * 0.11 * dorsalBlend;
      if (stripe > 0 && cosT > -0.1) {
        const band = Math.max(0, Math.sin(arcLen[i] * stripeFreq + Math.abs(sinT) * 0.7));
        k *= 1 - stripe * smooth(-0.1, 0.7, cosT) * Math.pow(band, 1.5);
      }
      if (ridgeH > 0 && cosT > 0.85) {
        k *= 0.82; // darker dorsal crest/osteoderms
      }

      colors.push(clamp(tmpColor.r * k, 0, 1), clamp(tmpColor.g * k, 0, 1), clamp(tmpColor.b * k, 0, 1));
    }
  }

  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  if (capStart) {
    const s0 = stations[0];
    const centerIdx = positions.length / 3;
    positions.push(s0.x, s0.y, s0.z);
    uvs.push(0, 0.5);
    colors.push(cTop.r * 0.9, cTop.g * 0.9, cTop.b * 0.9);
    for (let j = 0; j < radialSegs; j++) {
      indices.push(centerIdx, j, j + 1);
    }
  }

  if (capEnd) {
    const sEnd = stations[ringCount - 1];
    const centerIdx = positions.length / 3;
    const baseRow = (ringCount - 1) * cols;
    positions.push(sEnd.x, sEnd.y, sEnd.z);
    uvs.push(3, 0.5);
    colors.push(cTop.r * 0.9, cTop.g * 0.9, cTop.b * 0.9);
    for (let j = 0; j < radialSegs; j++) {
      indices.push(centerIdx, baseRow + j + 1, baseRow + j);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldSeam(geo, ringCount, cols);
  return geo;
}

// Builds a continuous multi-jointed limb mesh (shoulder/hip -> knee/elbow -> ankle -> foot + toes)
// with hierarchical pivot groups so joints bend smoothly with overlapping muscle volume.
function buildArticulatedLimb(cfg) {
  const {
    upperLen,
    lowerLen,
    rHip,
    rKnee,
    rAnkle,
    footLen,
    footWidth,
    toeCount = 3,
    clawLen = 0.22,
    skinColor,
    clawColor = 0xd8ceb8,
    isHind = true,
    metaLen = 0,
  } = cfg;

  const hipPivot = new THREE.Group();

  // Upper limb (thigh / upper arm) with muscular bulge at top and rounded knee cap at bottom
  const upperGeo = buildLoftedMesh(
    [
      { x: 0, y: rHip * 0.35, z: 0, ry: rHip * 0.85, rz: rHip * 0.85, bellyFlat: 0 },
      { x: 0, y: 0, z: 0, ry: rHip * 1.15, rz: rHip * 0.95, bellyFlat: 0 },
      { x: -upperLen * 0.04, y: -upperLen * 0.45, z: 0, ry: lerp(rHip, rKnee, 0.45) * 1.08, rz: lerp(rHip, rKnee, 0.45) * 0.9, bellyFlat: 0 },
      { x: 0, y: -upperLen, z: 0, ry: rKnee * 1.05, rz: rKnee * 0.98, bellyFlat: 0 },
      { x: 0, y: -upperLen - rKnee * 0.45, z: 0, ry: rKnee * 0.65, rz: rKnee * 0.65, bellyFlat: 0 },
    ],
    14,
    { top: skinColor, stripe: 0.15 }
  );
  const upperMesh = new THREE.Mesh(upperGeo, matSolid);
  upperMesh.castShadow = true;
  upperMesh.receiveShadow = true;
  hipPivot.add(upperMesh);

  // Knee / Elbow joint
  const kneePivot = new THREE.Group();
  kneePivot.position.set(0, -upperLen, 0);
  hipPivot.add(kneePivot);

  const lowerGeo = buildLoftedMesh(
    [
      { x: 0, y: rKnee * 0.4, z: 0, ry: rKnee * 0.75, rz: rKnee * 0.75, bellyFlat: 0 },
      { x: 0, y: 0, z: 0, ry: rKnee * 1.02, rz: rKnee * 0.95, bellyFlat: 0 },
      { x: -lowerLen * 0.03, y: -lowerLen * 0.4, z: 0, ry: lerp(rKnee, rAnkle, 0.4) * 1.06, rz: lerp(rKnee, rAnkle, 0.4) * 0.92, bellyFlat: 0 },
      { x: 0, y: -lowerLen, z: 0, ry: rAnkle * 1.04, rz: rAnkle * 1.02, bellyFlat: 0 },
      { x: 0, y: -lowerLen - rAnkle * 0.35, z: 0, ry: rAnkle * 0.7, rz: rAnkle * 0.7, bellyFlat: 0 },
    ],
    14,
    { top: skinColor, stripe: 0.1 }
  );
  const lowerMesh = new THREE.Mesh(lowerGeo, matSolid);
  lowerMesh.castShadow = true;
  lowerMesh.receiveShadow = true;
  kneePivot.add(lowerMesh);

  // Ankle & Foot (digitigrade animals get a raised metatarsus segment)
  let metaPivot = null;
  const anklePivot = new THREE.Group();
  if (metaLen > 0) {
    metaPivot = new THREE.Group();
    metaPivot.position.set(0, -lowerLen, 0);
    kneePivot.add(metaPivot);
    const meta = new THREE.Mesh(
      buildLoftedMesh(
        [
          { x: 0, y: rAnkle * 0.4, z: 0, ry: rAnkle * 0.8, rz: rAnkle * 0.8, bellyFlat: 0 },
          { x: 0, y: -metaLen * 0.5, z: 0, ry: rAnkle * 0.78, rz: rAnkle * 0.82, bellyFlat: 0 },
          { x: 0, y: -metaLen, z: 0, ry: rAnkle, rz: rAnkle * 1.1, bellyFlat: 0 },
        ],
        12,
        { top: skinColor, stripe: 0.08 }
      ),
      matSolid
    );
    meta.castShadow = true;
    metaPivot.add(meta);
    anklePivot.position.set(0, -metaLen, 0);
    metaPivot.add(anklePivot);
  } else {
    anklePivot.position.set(0, -lowerLen, 0);
    kneePivot.add(anklePivot);
  }

  const footGeos = [];
  const padGeo = buildLoftedMesh(
    [
      { x: -rAnkle * 0.75, y: -0.02, z: 0, ry: rAnkle * 0.65, rz: rAnkle * 0.85, bellyFlat: 0.4 },
      { x: 0, y: 0.02, z: 0, ry: rAnkle * 0.92, rz: footWidth * 0.52, bellyFlat: 0.45 },
      { x: footLen * 0.55, y: -0.04, z: 0, ry: rAnkle * 0.55, rz: footWidth * 0.58, bellyFlat: 0.5 },
      { x: footLen, y: -0.08, z: 0, ry: rAnkle * 0.28, rz: footWidth * 0.45, bellyFlat: 0.5 },
    ],
    12,
    { top: skinColor, belly: 0x453b2e, stripe: 0 }
  );
  footGeos.push(padGeo);

  // Splayed toes + keratin claws
  const clawGeos = [];
  for (let t = 0; t < toeCount; t++) {
    const frac = toeCount === 1 ? 0 : (t / (toeCount - 1)) * 2 - 1;
    const angle = frac * (isHind ? 0.36 : 0.42);
    const tz = frac * footWidth * 0.36;
    const tx = footLen * (0.86 - Math.abs(frac) * 0.12);

    const toeGeo = buildLoftedMesh(
      [
        { x: tx - 0.06, y: -0.06, z: tz, ry: rAnkle * 0.32, rz: rAnkle * 0.28, bellyFlat: 0.4 },
        { x: tx + footLen * 0.24, y: -0.1, z: tz + Math.sin(angle) * footLen * 0.22, ry: rAnkle * 0.22, rz: rAnkle * 0.2, bellyFlat: 0.4 },
      ],
      8,
      { top: skinColor, belly: 0x3f362b, stripe: 0 }
    );
    footGeos.push(toeGeo);

    const claw = new THREE.ConeGeometry(rAnkle * 0.16, clawLen, 7);
    claw.rotateZ(-Math.PI / 2 + 0.28);
    claw.rotateY(angle);
    claw.translate(
      tx + footLen * 0.26 + Math.cos(angle) * clawLen * 0.35,
      -0.12,
      tz + Math.sin(angle) * (footLen * 0.22 + clawLen * 0.35)
    );
    clawGeos.push(paintGeo(claw, clawColor, 0x8a7e68));
  }

  const footMesh = new THREE.Mesh(mergeGeometries(footGeos, false), matSolid);
  footMesh.castShadow = true;
  footMesh.receiveShadow = true;
  anklePivot.add(footMesh);

  if (clawGeos.length > 0) {
    const clawMesh = new THREE.Mesh(mergeGeometries(clawGeos, false), matHorn);
    clawMesh.castShadow = true;
    anklePivot.add(clawMesh);
  }

  return { hipPivot, kneePivot, metaPivot, anklePivot, upperLen, lowerLen, metaLen, rAnkle };
}

function paintGeo(geo, top, belly) {
  if (geo.index) geo = geo.toNonIndexed();
  geo.computeVertexNormals();
  const p = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const cTop = new THREE.Color(top);
  const cBelly = new THREE.Color(belly ?? top);
  const c = new THREE.Color();
  const arr = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    c.copy(cBelly).lerp(cTop, smooth(-0.5, 0.5, nrm.getY(i)));
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function makeEyePair(x, y, z, radius = 0.085, irisColor = 0xd99b26) {
  const g = new THREE.Group();
  const irisMat = matEye.clone();
  irisMat.color.setHex(irisColor);

  g.userData.blinkMeshes = [];
  for (const s of [1, -1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 12), irisMat);
    eye.position.set(x, y, s * z);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.52, 8, 8), matPupil);
    pupil.scale.set(0.7, 1.15, 0.55);
    pupil.position.set(x + radius * 0.15, y, s * (z + radius * 0.68));
    const lid = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.08, radius * 0.34, 8, 18), matLid);
    lid.position.set(x, y, s * (z + radius * 0.3));
    const glint = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.12, 6, 6), matGlint);
    glint.position.set(x + radius * 0.35, y + radius * 0.35, s * (z + radius * 0.98));
    g.add(eye, pupil, lid, glint);
    g.userData.blinkMeshes.push(eye, pupil, glint);
  }
  return g;
}

// Smooth eyelid blink envelope. Eyes remain independent of head motion and
// close briefly rather than shrinking permanently or popping between frames.
function animateEyePair(pair, t, seed = 0, alert = 0) {
  if (!pair?.userData?.blinkMeshes) return;
  const cycle = (t + seed * 0.173) % 4.7;
  const blink = cycle > 4.48 ? Math.sin(((cycle - 4.48) / 0.22) * Math.PI) : 0;
  const scaleY = 1 - blink * (0.88 - alert * 0.18);
  for (const eye of pair.userData.blinkMeshes) eye.scale.y = scaleY;
}

// ---------------------------------------------------------------------------
// Spine / Neck / Tail Deformer
// Bends the centreline segment by segment (so length is preserved) and carries
// each cross-section with it. Returns the tip transform for attaching a head.
// ---------------------------------------------------------------------------
function createSpineDeformer(mesh, length, centreY) {
  const geo = mesh.geometry;
  const posAttr = geo.attributes.position;
  const base = new Float32Array(posAttr.array);
  const N = 24;
  const pts = Array.from({ length: N + 1 }, () => new THREE.Vector3());
  const rots = Array.from({ length: N + 1 }, () => new THREE.Quaternion());
  const euler = new THREE.Euler();
  const v = new THREE.Vector3();
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const tip = { position: pts[N], quaternion: rots[N] };

  return function deform(pitchFn, yawFn) {
    pts[0].set(0, centreY(0), 0);
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      euler.set(0, -yawFn(u), pitchFn(u), 'YZX');
      rots[i].setFromEuler(euler);
      if (i > 0) {
        const um = (i - 0.5) / N;
        euler.set(0, -yawFn(um), pitchFn(um), 'YZX');
        v.set(length / N, centreY(u) - centreY((i - 1) / N), 0).applyEuler(euler);
        pts[i].copy(pts[i - 1]).add(v);
      }
    }
    const arr = posAttr.array;
    for (let i = 0; i < posAttr.count; i++) {
      const bx = base[i * 3];
      const u = clamp(bx / length, 0, 1);
      const f = u * N;
      const k = Math.min(N - 1, Math.floor(f));
      q.copy(rots[k]).slerp(rots[k + 1], f - k);
      v.set(bx - u * length, base[i * 3 + 1] - centreY(u), base[i * 3 + 2]).applyQuaternion(q);
      p.copy(pts[k]).lerp(pts[k + 1], f - k).add(v);
      arr[i * 3] = p.x;
      arr[i * 3 + 1] = p.y;
      arr[i * 3 + 2] = p.z;
    }
    posAttr.needsUpdate = true;
    geo.computeVertexNormals();
    return tip;
  };
}

// ---------------------------------------------------------------------------
// Planted-foot locomotion: stance feet stay fixed on the terrain, swing feet
// arc to the next footfall, and two-bone IK solves each leg to reach them.
// ---------------------------------------------------------------------------
const _hip = new THREE.Vector3();

function createGait(root, body, legs, opt) {
  const { stride, duty, lift, metaAngle = 0 } = opt;
  for (const l of legs) {
    l.foot = null;
    l.swinging = false;
    l.from = { x: 0, z: 0 };
  }
  let cycle = Math.random();

  const homeAt = (l, x, z, theta, ahead) => {
    const co = Math.cos(theta), si = Math.sin(theta);
    const lx = l.homeX + ahead;
    return { x: x + co * lx - si * l.homeZ, z: z + si * lx + co * l.homeZ };
  };

  return function step(c) {
    const speed = c.speed;
    let unsettled = false;
    for (const l of legs) {
      const h = homeAt(l, c.x, c.z, c.theta, 0);
      if (!l.foot || Math.hypot(l.foot.x - h.x, l.foot.z - h.z) > stride * 2) {
        l.foot = { x: h.x, z: h.z, lift: 0 };
        l.swinging = false;
      }
      if (l.swinging || Math.hypot(l.foot.x - h.x, l.foot.z - h.z) > stride * 0.2) unsettled = true;
    }
    let rate = speed / stride;
    // Shuffle the feet back under the body after stopping or turning on the spot.
    if (speed < 0.35 && unsettled && c.cr < 0.05) rate = Math.max(rate, 0.42);
    cycle = (cycle + rate * c.dt) % 1;

    root.updateMatrixWorld(true);
    for (const l of legs) {
      const u = (cycle + l.off) % 1;
      const swing = u >= duty && rate > 0;
      if (swing) {
        if (!l.swinging) {
          if (u > duty + (1 - duty) * 0.5) { place(l, c); continue; }
          l.swinging = true;
          l.from.x = l.foot.x;
          l.from.z = l.foot.z;
          l.u0 = u;
        }
        const s = clamp((u - l.u0) / (1 - l.u0), 0, 1);
        const travel = speed > 0.35 ? (1 - u) * stride : 0;
        const ahead = travel + (speed > 0.35 ? stride * duty * 0.5 : 0);
        const to = homeAt(l, c.x, c.z, c.theta, ahead);
        const e = s * s * (3 - 2 * s);
        l.foot.x = lerp(l.from.x, to.x, e);
        l.foot.z = lerp(l.from.z, to.z, e);
        l.foot.lift = Math.sin(s * Math.PI) * lift;
        l.curl = Math.sin(s * Math.PI);
      } else {
        l.swinging = false;
        l.foot.lift = damp(l.foot.lift, 0, 20, c.dt);
        l.curl = damp(l.curl ?? 0, 0, 14, c.dt);
      }
      place(l, c);
    }
    return cycle;
  };

  function place(l, c) {
    const ankleH = l.rAnkle * 0.62;
    _hip.set(l.foot.x, height(l.foot.x, l.foot.z) + ankleH + l.foot.lift, l.foot.z);
    body.worldToLocal(_hip);
    let meta = 0;
    if (l.metaLen) {
      meta = metaAngle - (l.curl ?? 0) * 0.55 + c.cr * 0.7;
      _hip.x -= Math.sin(meta) * l.metaLen;
      _hip.y += Math.cos(meta) * l.metaLen;
    }
    _hip.sub(l.hipPivot.position);
    const a = l.upperLen, b = l.lowerLen;
    const planeY = Math.max(0.05, Math.hypot(_hip.y, _hip.z));
    const roll = clamp(Math.atan2(-_hip.z, Math.max(-_hip.y, 0.2)), -0.5, 0.5);
    const d = clamp(Math.hypot(_hip.x, planeY), Math.abs(a - b) + 0.12, (a + b) * 0.999);
    const phi = Math.atan2(_hip.x, planeY);
    const alpha = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
    const bend = Math.PI - Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1));
    const hip = phi + l.kneeDir * alpha;
    const knee = -l.kneeDir * bend;
    l.hipPivot.rotation.set(roll, 0, hip);
    l.kneePivot.rotation.z = knee;
    if (l.metaPivot) l.metaPivot.rotation.z = meta - hip - knee;
    l.anklePivot.rotation.set(-roll, 0, -(l.metaPivot ? meta : hip + knee) - (l.curl ?? 0) * 0.45);
  }
}

// Direction from an animal to whatever it is watching, in its own frame.
function lookYaw(c, limit) {
  return clamp(c.look ?? 0, -limit, limit);
}

// ---------------------------------------------------------------------------
// 1. Sauropod (Brachiosaurus / Diplodocid hybrid):
// Seamless lofted body + continuous spline-deformed neck & whip tail +
// 4 columnar elephantine legs with knee/ankle joints and grounded padded feet.
// ---------------------------------------------------------------------------
function buildSauropod() {
  const SKIN = 0x688255;
  const BELLY = 0xc9bfa0;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Seamless main torso (pelvis -> ribcage -> high shoulders -> neck base)
  const torsoGeo = buildLoftedMesh(
    [
      { x: -3.6, y: 3.1, z: 0, ry: 0.72, rz: 0.68, ridge: 0.08 },
      { x: -2.4, y: 3.55, z: 0, ry: 1.38, rz: 1.25, ridge: 0.14 },
      { x: -1.0, y: 3.75, z: 0, ry: 1.65, rz: 1.48, ridge: 0.16 },
      { x: 0.6, y: 3.95, z: 0, ry: 1.78, rz: 1.52, ridge: 0.18 },
      { x: 2.1, y: 4.18, z: 0, ry: 1.52, rz: 1.28, ridge: 0.16 },
      { x: 3.1, y: 4.35, z: 0, ry: 0.92, rz: 0.78, ridge: 0.12 },
    ],
    24,
    { top: SKIN, belly: BELLY, stripe: 0.32, stripeFreq: 1.6 }
  );
  const torsoMesh = new THREE.Mesh(torsoGeo, matSolid);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  body.add(torsoMesh);

  // Seamless continuous neck (8.8m long, tapering smoothly to sculpted head)
  const neckRoot = new THREE.Group();
  neckRoot.position.set(2.85, 4.28, 0);
  body.add(neckRoot);

  const neckStations = [];
  const N_STATIONS = 18;
  const NECK_LEN = 8.6;
  for (let i = 0; i <= N_STATIONS; i++) {
    const t = i / N_STATIONS;
    const x = t * NECK_LEN;
    const y = Math.pow(t, 1.25) * 3.8;
    const r = lerp(0.86, 0.25, Math.pow(t, 0.78));
    neckStations.push({
      x,
      y,
      z: 0,
      ry: r * 1.12,
      rz: r * 0.85,
      ridge: lerp(0.12, 0.03, t),
      bellyFlat: 0.1,
    });
  }
  const neckGeo = buildLoftedMesh(neckStations, 18, {
    top: SKIN,
    belly: BELLY,
    stripe: 0.28,
    stripeFreq: 1.8,
  });
  const neckMesh = new THREE.Mesh(neckGeo, matSolid);
  neckMesh.castShadow = true;
  neckMesh.receiveShadow = true;
  neckRoot.add(neckMesh);
  const deformNeck = createSpineDeformer(neckMesh, NECK_LEN, (u) => Math.pow(u, 1.25) * 3.8);

  // Sculpted Sauropod Head (arched nasal crest + blunt snout + jaw)
  const headPivot = new THREE.Group();
  headPivot.position.set(NECK_LEN, 3.8, 0);
  neckRoot.add(headPivot);

  const headGeo = buildLoftedMesh(
    [
      { x: -0.15, y: 0.0, z: 0, ry: 0.26, rz: 0.23 },
      { x: 0.25, y: 0.06, z: 0, ry: 0.34, rz: 0.29, ridge: 0.08 },
      { x: 0.62, y: 0.04, z: 0, ry: 0.32, rz: 0.27, ridge: 0.11 }, // nasal crest
      { x: 0.95, y: -0.05, z: 0, ry: 0.21, rz: 0.24 },
      { x: 1.18, y: -0.08, z: 0, ry: 0.13, rz: 0.19 },
    ],
    16,
    { top: SKIN, belly: BELLY, stripe: 0.1 }
  );
  const headMesh = new THREE.Mesh(headGeo, matSolid);
  headMesh.castShadow = true;
  headPivot.add(headMesh);
  const eyes = makeEyePair(0.45, 0.14, 0.25, 0.065, 0xd49b2a);
  headPivot.add(eyes);

  // Seamless continuous whip tail (10.5m long, tapering to a fine tip)
  const tailRoot = new THREE.Group();
  tailRoot.position.set(-3.35, 3.15, 0);
  tailRoot.rotation.y = Math.PI;
  body.add(tailRoot);

  const tailStations = [];
  const T_STATIONS = 18;
  const TAIL_LEN = 10.5;
  for (let i = 0; i <= T_STATIONS; i++) {
    const t = i / T_STATIONS;
    const x = t * TAIL_LEN;
    const y = -Math.sin(t * Math.PI * 0.85) * 0.55 - t * 0.65;
    const r = lerp(0.76, 0.035, Math.pow(t, 0.72));
    tailStations.push({
      x,
      y,
      z: 0,
      ry: r * 1.08,
      rz: r * 0.92,
      ridge: lerp(0.1, 0.0, t),
    });
  }
  const tailGeo = buildLoftedMesh(tailStations, 16, {
    top: SKIN,
    belly: BELLY,
    stripe: 0.3,
    stripeFreq: 1.7,
  });
  const tailMesh = new THREE.Mesh(tailGeo, matSolid);
  tailMesh.castShadow = true;
  tailMesh.receiveShadow = true;
  tailRoot.add(tailMesh);
  const deformTail = createSpineDeformer(tailMesh, TAIL_LEN, (u) => -Math.sin(u * Math.PI * 0.85) * 0.55 - u * 0.65);

  // 4 Articulated Columnar Legs (zero floating gaps, grounded feet)
  const frontHipY = 3.25;
  const backHipY = 2.95;
  const legSpecs = [
    { x: 1.85, y: frontHipY, z: 1.05, upper: 1.65, lower: 1.55, rH: 0.62, rK: 0.48, rA: 0.42, off: 0, front: true },
    { x: 1.85, y: frontHipY, z: -1.05, upper: 1.65, lower: 1.55, rH: 0.62, rK: 0.48, rA: 0.42, off: Math.PI, front: true },
    { x: -1.95, y: backHipY, z: 1.05, upper: 1.52, lower: 1.38, rH: 0.66, rK: 0.48, rA: 0.42, off: Math.PI * 0.5, front: false },
    { x: -1.95, y: backHipY, z: -1.05, upper: 1.52, lower: 1.38, rH: 0.66, rK: 0.48, rA: 0.42, off: Math.PI * 1.5, front: false },
  ];

  const legs = legSpecs.map((ls) => {
    const limb = buildArticulatedLimb({
      upperLen: ls.upper,
      lowerLen: ls.lower,
      rHip: ls.rH,
      rKnee: ls.rK,
      rAnkle: ls.rA,
      footLen: 0.62,
      footWidth: 0.88,
      toeCount: 4,
      clawLen: 0.18,
      skinColor: SKIN,
      isHind: !ls.front,
    });
    limb.hipPivot.position.set(ls.x, ls.y, ls.z);
    body.add(limb.hipPivot);
    return {
      ...limb,
      homeX: ls.x,
      homeZ: ls.z * 1.08,
      kneeDir: ls.front ? -1 : 1,
      off: ls.front ? (ls.z > 0 ? 0.25 : 0.75) : ls.z > 0 ? 0 : 0.5,
    };
  });
  const gait = createGait(root, body, legs, { stride: 3.0, duty: 0.72, lift: 0.4 });

  let cycle = 0;
  function anim(c) {
    const m = c.m;
    const ph = c.phase;
    const t = c.t;
    const awake = 1 - c.cr;
    animateEyePair(eyes, t, c.phSeed, c.alert);

    // Breathing ribcage expansion (scaled about the torso centre)
    const breath = Math.sin(t * 1.5 + c.phSeed) * (0.016 + 0.012 * m);
    torsoMesh.scale.set(1, 1 + breath, 1 + breath * 1.3);
    torsoMesh.position.y = -3.8 * breath;

    // Heavy weight transfer: the body settles on each footfall and sways over the support side.
    body.position.y = -c.cr * 1.55 - 0.05 * m + Math.sin(ph * 2) * 0.05 * m;
    body.position.z = Math.sin(ph) * 0.09 * m;
    body.rotation.x = Math.sin(ph) * 0.028 * m;
    body.rotation.z = Math.cos(ph * 2) * 0.012 * m;
    cycle = gait(c);

    // Continuous spline-deformed neck & head tracking
    const neckPitchBase = lerp(lerp(0.05, -0.62, c.gr), -0.48, c.cr) + c.alert * 0.14 * awake;
    const neckSway =
      c.cr * 0.26 +
      (Math.sin(t * 0.42 + c.phSeed) * 0.08 + Math.sin(t * 0.7 + c.phSeed) * 0.15 * c.alert) * awake;

    const look = lookYaw(c, 1.2) * awake;
    const tip = deformNeck(
      (u) => neckPitchBase * Math.pow(u, 0.85) + Math.sin(ph * 2 - u * 2.2) * 0.025 * m,
      (u) => (neckSway * 0.6 + look - c.turnLag * 0.5) * Math.pow(u, 1.1)
    );

    // The head rides exactly on the neck tip while partly levelling itself.
    headPivot.position.copy(tip.position);
    headPivot.rotation.set(
      0,
      -(neckSway * 0.6 + look) * 1.1,
      lerp(lerp(-0.12, -0.35, c.gr), -0.2, c.cr) + neckPitchBase * 0.25 +
        Math.sin(t * 5.5) * 0.045 * c.gr * awake + c.ro * 0.4,
      'YZX'
    );

    // Continuous swaying whip tail
    deformTail(
      (u) => -0.05 * u + Math.sin(ph * 2 - u * 2.5) * 0.025 * m,
      (u) => (Math.sin(t * 0.9 - u * 3.4) * 0.1 + Math.sin(ph - u * 3) * 0.1 * m + c.turnLag * 1.1) * Math.pow(u, 0.9) * (0.25 + 0.75 * awake)
    );
  }

  return { root, anim, cycle: () => cycle };
}

// ---------------------------------------------------------------------------
// 2. Triceratops:
// Seamless broad barrel body + muscular neck + sculpted skull with curved
// brow horns, nasal horn, keratin beak, and scalloped bony frill.
// ---------------------------------------------------------------------------
function buildTrike() {
  const SKIN = 0x846f4e;
  const BELLY = 0xcbbda0;
  const FRILL_COL = 0x995335;
  const HORN_COL = 0xebe3cd;

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Seamless torso from rump through wide ribcage to thick muscular neck
  const torsoGeo = buildLoftedMesh(
    [
      { x: -2.35, y: 1.85, z: 0, ry: 0.58, rz: 0.56, ridge: 0.08 },
      { x: -1.45, y: 2.08, z: 0, ry: 1.06, rz: 1.02, ridge: 0.12 },
      { x: -0.2, y: 2.18, z: 0, ry: 1.24, rz: 1.22, ridge: 0.14 },
      { x: 1.05, y: 2.12, z: 0, ry: 1.14, rz: 1.08, ridge: 0.12 },
      { x: 1.95, y: 1.98, z: 0, ry: 0.82, rz: 0.78, ridge: 0.08 },
    ],
    22,
    { top: SKIN, belly: BELLY, stripe: 0.28, stripeFreq: 2.2 }
  );
  const torsoMesh = new THREE.Mesh(torsoGeo, matSolid);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  body.add(torsoMesh);

  // Seamless tapering tail
  const tailRoot = new THREE.Group();
  tailRoot.position.set(-2.2, 1.86, 0);
  tailRoot.rotation.y = Math.PI;
  body.add(tailRoot);

  const TAIL_LEN = 3.4;
  const tailStations = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    tailStations.push({
      x: t * TAIL_LEN,
      y: -Math.pow(t, 1.3) * 0.65,
      z: 0,
      ry: lerp(0.56, 0.05, Math.pow(t, 0.8)),
      rz: lerp(0.54, 0.05, Math.pow(t, 0.8)),
      ridge: lerp(0.08, 0, t),
    });
  }
  const tailMesh = new THREE.Mesh(
    buildLoftedMesh(tailStations, 14, { top: SKIN, belly: BELLY, stripe: 0.25 }),
    matSolid
  );
  tailMesh.castShadow = true;
  tailRoot.add(tailMesh);
  const deformTail = createSpineDeformer(tailMesh, TAIL_LEN, (u) => -Math.pow(u, 1.3) * 0.65);

  // Sculpted Triceratops Head + Frill + 3 Curved Horns + Parrot Beak
  const head = new THREE.Group();
  head.position.set(1.88, 1.98, 0);
  body.add(head);

  const skullGeo = buildLoftedMesh(
    [
      { x: -0.1, y: 0.0, z: 0, ry: 0.72, rz: 0.68 },
      { x: 0.45, y: -0.02, z: 0, ry: 0.68, rz: 0.62, ridge: 0.08 },
      { x: 1.02, y: -0.12, z: 0, ry: 0.48, rz: 0.44, ridge: 0.1 },
      { x: 1.48, y: -0.24, z: 0, ry: 0.28, rz: 0.26 },
    ],
    18,
    { top: SKIN, belly: BELLY, stripe: 0.15 }
  );
  const skullMesh = new THREE.Mesh(skullGeo, matSolid);
  skullMesh.castShadow = true;
  head.add(skullMesh);

  // Keratin hooked beak
  const beakGeo = buildLoftedMesh(
    [
      { x: 1.35, y: -0.24, z: 0, ry: 0.28, rz: 0.25 },
      { x: 1.72, y: -0.32, z: 0, ry: 0.2, rz: 0.17 },
      { x: 1.88, y: -0.44, z: 0, ry: 0.06, rz: 0.06 },
    ],
    12,
    { top: 0x3b3328, belly: 0x524738, stripe: 0 }
  );
  const beakMesh = new THREE.Mesh(beakGeo, matHorn);
  beakMesh.castShadow = true;
  head.add(beakMesh);

  // Sculpted bony frill with scalloped epioccipital edge
  const frillShape = new THREE.Shape();
  const frillPts = 28;
  for (let i = 0; i <= frillPts; i++) {
    const a = (i / frillPts) * TAU;
    const scallop = 1 + 0.065 * Math.cos(a * 11);
    const rx = Math.cos(a) * 1.18 * scallop;
    const ry = Math.sin(a) * 1.32 * scallop;
    if (i === 0) frillShape.moveTo(rx, ry);
    else frillShape.lineTo(rx, ry);
  }
  const frillGeo = new THREE.ExtrudeGeometry(frillShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 3,
  });
  frillGeo.rotateY(Math.PI / 2);
  frillGeo.rotateZ(0.48);
  frillGeo.translate(-0.18, 0.58, 0);
  const frillMesh = new THREE.Mesh(paintGeo(frillGeo, FRILL_COL, 0x693722), matSolid);
  frillMesh.castShadow = true;
  frillMesh.receiveShadow = true;
  head.add(frillMesh);

  // Curved Brow Horns & Nasal Horn (lofted along slight upward curve)
  const hornGeos = [];
  for (const s of [1, -1]) {
    const browStations = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      browStations.push({
        x: 0.65 + t * 1.55,
        y: 0.42 + Math.sin(t * Math.PI * 0.65) * 0.22 + t * 0.26,
        z: s * (0.36 + t * 0.14),
        ry: lerp(0.15, 0.015, Math.pow(t, 0.85)),
        rz: lerp(0.15, 0.015, Math.pow(t, 0.85)),
      });
    }
    hornGeos.push(buildLoftedMesh(browStations, 12, { top: HORN_COL, belly: 0xb8ad94, stripe: 0 }));
  }
  // Nasal horn
  const nasalStations = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    nasalStations.push({
      x: 1.38 + t * 0.36,
      y: -0.02 + t * 0.44,
      z: 0,
      ry: lerp(0.12, 0.015, t),
      rz: lerp(0.12, 0.015, t),
    });
  }
  hornGeos.push(buildLoftedMesh(nasalStations, 10, { top: HORN_COL, belly: 0xb8ad94, stripe: 0 }));

  const hornsMesh = new THREE.Mesh(mergeGeometries(hornGeos, false), matHorn);
  hornsMesh.castShadow = true;
  head.add(hornsMesh);
  const eyes = makeEyePair(0.76, 0.14, 0.52, 0.07, 0xc98b24);
  head.add(eyes);

  // Epoccipital spikes around the frill margin and small cheek horns
  const spikes = [];
  for (let i = 0; i < 13; i++) {
    const a = -1.9 + (i / 12) * 3.8;
    const cone = new THREE.ConeGeometry(0.085, 0.24, 8);
    cone.translate(0, 0.08, 0);
    cone.rotateX(a);
    cone.translate(0, Math.cos(a) * 1.3, Math.sin(a) * 1.18);
    cone.rotateZ(0.48);
    cone.translate(-0.12, 0.58, 0);
    spikes.push(paintGeo(cone, HORN_COL, 0x8d7658));
  }
  for (const s of [1, -1]) {
    const cheek = new THREE.ConeGeometry(0.13, 0.34, 8);
    cheek.rotateX(s * 2.2);
    cheek.translate(0.55, -0.3, s * 0.64);
    spikes.push(paintGeo(cheek, HORN_COL, 0x8d7658));
  }
  head.add(new THREE.Mesh(mergeGeometries(spikes, false), matHorn));

  // 4 Articulated Muscular Legs
  const hipY = 1.72;
  const legs = [
    { x: 1.32, z: 0.92, off: 0, front: true },
    { x: 1.32, z: -0.92, off: Math.PI, front: true },
    { x: -1.38, z: 0.95, off: Math.PI * 0.5, front: false },
    { x: -1.38, z: -0.95, off: Math.PI * 1.5, front: false },
  ].map((ls) => {
    const limb = buildArticulatedLimb({
      upperLen: 0.88,
      lowerLen: 0.82,
      rHip: 0.46,
      rKnee: 0.34,
      rAnkle: 0.28,
      footLen: 0.48,
      footWidth: 0.64,
      toeCount: 3,
      clawLen: 0.16,
      skinColor: SKIN,
      isHind: !ls.front,
    });
    limb.hipPivot.position.set(ls.x, hipY, ls.z);
    body.add(limb.hipPivot);
    return {
      ...limb,
      homeX: ls.x,
      homeZ: ls.z * 1.1,
      kneeDir: ls.front ? -1 : 1,
      off: ls.front ? (ls.z > 0 ? 0.25 : 0.75) : ls.z > 0 ? 0 : 0.5,
    };
  });
  const gait = createGait(root, body, legs, { stride: 1.9, duty: 0.66, lift: 0.3 });

  let cycle = 0;
  function anim(c) {
    const m = c.m;
    const ph = c.phase;
    const t = c.t;
    const awake = 1 - c.cr;
    animateEyePair(eyes, t, c.phSeed, c.alert);

    const breath = Math.sin(t * 1.9 + c.phSeed) * (0.018 + 0.016 * m);
    torsoMesh.scale.set(1, 1 + breath, 1 + breath * 1.3);
    torsoMesh.position.y = -2.1 * breath;

    body.position.y = -c.cr * 0.72 - 0.04 * m + Math.sin(ph * 2) * 0.04 * m;
    body.position.z = Math.sin(ph) * 0.06 * m;
    body.rotation.x = Math.sin(ph) * 0.03 * m;
    body.rotation.z = Math.cos(ph * 2) * 0.016 * m - c.defend * 0.04;
    cycle = gait(c);

    head.rotation.z =
      lerp(lerp(-0.05, -0.78, c.gr), -0.45, c.cr) +
      c.alert * 0.1 * awake -
      c.defend * (0.38 + Math.max(0, Math.sin(t * 2.3)) * 0.14) +
      Math.sin(ph * 2) * 0.035 * m +
      Math.sin(t * 6) * 0.035 * c.gr * awake +
      c.ro * 0.3 +
      Math.sin(t * 2.8 + c.phSeed) * 0.04 * c.gr * awake;
    head.rotation.y =
      -lookYaw(c, 0.75) * awake +
      (Math.sin(t * 0.55 + c.phSeed) * 0.09 + Math.sin(t * 1.5 + c.phSeed) * 0.14 * c.alert +
        Math.sin(t * 0.8 + c.phSeed) * 0.18 * (c.reaction ?? 0)) * awake;

    deformTail(
      (u) => -0.06 * u + c.alert * 0.18 * u,
      (u) => (Math.sin(t * 1.15 - u * 3.0) * 0.09 + Math.sin(ph - u * 2.5) * 0.09 * m + c.turnLag) * Math.pow(u, 0.9) * (0.25 + 0.75 * awake)
    );
  }

  return { root, anim, cycle: () => cycle };
}

// ---------------------------------------------------------------------------
// 3. Tyrannosaurus rex:
// Seamless powerful torso + S-curved muscular neck + massive sculpted skull
// with brow ridges, serrated teeth, hinged lower jaw, clawed 2-fingered arms,
// counterbalancing tail, and heavy digitigrade hindlimbs.
// ---------------------------------------------------------------------------
function buildRex() {
  const SKIN = 0x5d4f38;
  const BELLY = 0xb8a888;
  const TEETH = 0xf2ebd4;

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const upper = new THREE.Group();
  upper.position.set(0, 3.05, 0);
  body.add(upper);

  // Seamless torso + muscular S-curved neck
  const torsoGeo = buildLoftedMesh(
    [
      { x: -1.95, y: 0.05, z: 0, ry: 0.68, rz: 0.58, ridge: 0.1 },
      { x: -0.9, y: 0.1, z: 0, ry: 1.05, rz: 0.88, ridge: 0.15 },
      { x: 0.35, y: 0.15, z: 0, ry: 1.14, rz: 0.92, ridge: 0.16 },
      { x: 1.35, y: 0.25, z: 0, ry: 0.92, rz: 0.74, ridge: 0.14 },
      { x: 1.95, y: 0.52, z: 0, ry: 0.66, rz: 0.54, ridge: 0.12 },
      { x: 2.38, y: 0.85, z: 0, ry: 0.54, rz: 0.45, ridge: 0.1 },
    ],
    22,
    { top: SKIN, belly: BELLY, stripe: 0.36, stripeFreq: 2.2 }
  );
  const torsoMesh = new THREE.Mesh(torsoGeo, matSolid);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  upper.add(torsoMesh);

  // Sculpted T. rex Skull + Brow Bosses + Upper Teeth
  const head = new THREE.Group();
  head.position.set(2.28, 0.86, 0);
  upper.add(head);

  const craniumGeo = buildLoftedMesh(
    [
      { x: -0.1, y: 0.02, z: 0, ry: 0.52, rz: 0.46, ridge: 0.08 },
      { x: 0.45, y: 0.06, z: 0, ry: 0.56, rz: 0.52, ridge: 0.12 },
      { x: 0.92, y: 0.02, z: 0, ry: 0.42, rz: 0.38, ridge: 0.1 },
      { x: 1.48, y: -0.04, z: 0, ry: 0.32, rz: 0.28, ridge: 0.06 },
      { x: 1.82, y: -0.07, z: 0, ry: 0.2, rz: 0.2 },
    ],
    18,
    { top: SKIN, belly: 0x423626, stripe: 0.15 }
  );
  const craniumMesh = new THREE.Mesh(craniumGeo, matSolid);
  craniumMesh.castShadow = true;
  head.add(craniumMesh);

  // Lacrimal/postorbital brow horns
  const browGeos = [];
  for (const s of [1, -1]) {
    const brow = buildLoftedMesh(
      [
        { x: 0.48, y: 0.42, z: s * 0.32, ry: 0.12, rz: 0.12 },
        { x: 0.72, y: 0.52, z: s * 0.38, ry: 0.14, rz: 0.13 },
        { x: 0.96, y: 0.42, z: s * 0.32, ry: 0.08, rz: 0.09 },
      ],
      10,
      { top: 0x3b3123, belly: 0x3b3123, stripe: 0 }
    );
    browGeos.push(brow);
  }
  head.add(new THREE.Mesh(mergeGeometries(browGeos, false), matSolid));
  const eyes = makeEyePair(0.75, 0.24, 0.39, 0.075, 0xe8a825);
  head.add(eyes);

  // Upper teeth row
  const upperTeeth = [];
  for (let i = 0; i < 8; i++) {
    const x = 0.62 + i * 0.145;
    const zOff = lerp(0.32, 0.17, i / 7);
    const sc = i === 0 || i === 7 ? 0.75 : 1.1;
    for (const s of [1, -1]) {
      const t = new THREE.ConeGeometry(0.042 * sc, 0.24 * sc, 7);
      t.rotateZ(Math.PI);
      t.translate(x, -0.25, s * zOff);
      upperTeeth.push(paintGeo(t, TEETH, 0xd4c8aa));
    }
  }
  head.add(new THREE.Mesh(mergeGeometries(upperTeeth, false), matHorn));

  // Articulated Lower Jaw + Lower Teeth
  const jaw = new THREE.Group();
  jaw.position.set(0.45, -0.22, 0);
  head.add(jaw);

  const jawGeo = buildLoftedMesh(
    [
      { x: -0.05, y: 0.02, z: 0, ry: 0.24, rz: 0.34 },
      { x: 0.48, y: -0.04, z: 0, ry: 0.2, rz: 0.28 },
      { x: 1.05, y: -0.02, z: 0, ry: 0.14, rz: 0.19 },
      { x: 1.32, y: 0.01, z: 0, ry: 0.09, rz: 0.13 },
    ],
    14,
    { top: 0x6e3a34, belly: BELLY, stripe: 0 }
  );
  const jawMesh = new THREE.Mesh(jawGeo, matSolid);
  jawMesh.castShadow = true;
  jaw.add(jawMesh);

  const lowerTeeth = [];
  for (let i = 0; i < 7; i++) {
    const x = 0.24 + i * 0.145;
    const zOff = lerp(0.24, 0.12, i / 6);
    for (const s of [1, -1]) {
      const t = new THREE.ConeGeometry(0.036, 0.19, 6);
      t.translate(x, 0.12, s * zOff);
      lowerTeeth.push(paintGeo(t, TEETH, 0xd4c8aa));
    }
  }
  jaw.add(new THREE.Mesh(mergeGeometries(lowerTeeth, false), matHorn));

  // Two-fingered clawed forelimbs
  const arms = [];
  for (const s of [1, -1]) {
    const arm = buildArticulatedLimb({
      upperLen: 0.46,
      lowerLen: 0.36,
      rHip: 0.14,
      rKnee: 0.09,
      rAnkle: 0.07,
      footLen: 0.16,
      footWidth: 0.16,
      toeCount: 2,
      clawLen: 0.12,
      skinColor: SKIN,
      isHind: false,
    });
    arm.hipPivot.position.set(1.58, -0.36, s * 0.56);
    arm.hipPivot.rotation.z = 0.42;
    arm.kneePivot.rotation.z = 0.75;
    upper.add(arm.hipPivot);
    arms.push(arm);
  }

  // Heavy counterbalancing tail
  const tailRoot = new THREE.Group();
  tailRoot.position.set(-1.85, 0.06, 0);
  tailRoot.rotation.y = Math.PI;
  upper.add(tailRoot);

  const TAIL_LEN = 8.4;
  const tailStations = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    tailStations.push({
      x: t * TAIL_LEN,
      y: Math.sin(t * Math.PI) * 0.12 - t * 0.28,
      z: 0,
      ry: lerp(0.68, 0.04, Math.pow(t, 0.76)),
      rz: lerp(0.58, 0.04, Math.pow(t, 0.76)),
      ridge: lerp(0.12, 0.0, t),
    });
  }
  const tailMesh = new THREE.Mesh(
    buildLoftedMesh(tailStations, 16, { top: SKIN, belly: BELLY, stripe: 0.34, stripeFreq: 2.0 }),
    matSolid
  );
  tailMesh.castShadow = true;
  tailMesh.receiveShadow = true;
  tailRoot.add(tailMesh);
  const deformTail = createSpineDeformer(tailMesh, TAIL_LEN, (u) => Math.sin(u * Math.PI) * 0.12 - u * 0.28);

  // Heavy Digitigrade Hindlimbs
  const HIP = 2.82;
  const legs = [
    { sz: 1, off: 0 },
    { sz: -1, off: Math.PI },
  ].map(({ sz, off }) => {
    const limb = buildArticulatedLimb({
      upperLen: 1.22,
      lowerLen: 1.24,
      metaLen: 0.78,
      rHip: 0.62,
      rKnee: 0.34,
      rAnkle: 0.22,
      footLen: 0.68,
      footWidth: 0.66,
      toeCount: 3,
      clawLen: 0.24,
      skinColor: SKIN,
      isHind: true,
    });
    limb.hipPivot.position.set(-0.22, HIP, sz * 0.76);
    body.add(limb.hipPivot);
    return { ...limb, homeX: 0.05, homeZ: sz * 0.66, kneeDir: 1, off: off ? 0.5 : 0 };
  });
  const gait = createGait(root, body, legs, { stride: 3.5, duty: 0.63, lift: 0.55, metaAngle: 0.42 });

  // Row of low dorsal bumps from the skull to the hips
  const bumps = [];
  for (let i = 0; i < 24; i++) {
    const x = -1.7 + i * 0.15;
    const y = x < 0.35 ? 1.0 + (x + 1.7) * 0.15 : x < 1.35 ? 1.31 - (x - 0.35) * 0.04 : 1.25 + (x - 1.35) * 0.32;
    const cone = new THREE.ConeGeometry(0.055, 0.13 + hash(i) * 0.07, 6);
    cone.rotateZ(0.3);
    cone.translate(x, y + 0.02, 0);
    bumps.push(paintGeo(cone, 0x3b3123, SKIN));
  }
  upper.add(new THREE.Mesh(mergeGeometries(bumps, false), matSolid));

  let cycle = 0;
  function anim(c) {
    const m = c.m;
    const ph = c.phase;
    const t = c.t;
    const awake = 1 - c.cr;
    animateEyePair(eyes, t, c.phSeed, c.alert);

    const breath = Math.sin(t * 1.8 + c.phSeed) * (0.022 + 0.018 * m);
    torsoMesh.scale.set(1, 1 + breath, 1 + breath * 1.3);
    torsoMesh.position.y = -0.15 * breath;

    body.position.y = -c.cr * 1.75 - 0.06 * m + Math.sin(ph * 2) * 0.09 * m;
    body.position.z = Math.sin(ph) * 0.17 * m;
    body.rotation.x = Math.sin(ph) * 0.045 * m;
    cycle = gait(c);

    upper.rotation.z = -0.04 - c.ro * 0.08 + Math.cos(ph * 2) * 0.03 * m - c.gr * 0.24 * awake;
    upper.rotation.y = -Math.sin(ph) * 0.07 * m;

    for (let i = 0; i < arms.length; i++) {
      arms[i].hipPivot.rotation.z = 0.42 + Math.sin(t * 2.2 + i + c.phSeed) * 0.08 * awake;
    }

    head.rotation.z =
      Math.sin(t * 1.35 + c.phSeed) * 0.055 * awake -
      0.44 * c.cr +
      0.36 * c.ro +
      c.alert * 0.08 * awake -
      c.gr * (0.3 + Math.sin(t * 7) * 0.025) * awake -
      Math.cos(ph * 2) * 0.03 * m;
    head.rotation.y = (-lookYaw(c, 0.9) + Math.sin(t * 0.85 + c.phSeed) * 0.07) * awake;
    head.rotation.x = Math.sin(t * 0.37 + c.phSeed) * 0.12 * c.alert + Math.sin(t * 23) * 0.025 * c.ro;
    jaw.rotation.z = -(c.ro * 0.66 + Math.max(0, Math.sin(t * 2.1 + c.phSeed)) * 0.045 * awake);

    deformTail(
      (u) => 0.08 * u + Math.sin(ph * 2 - u * 2.0) * 0.03 * m,
      (u) => (Math.sin(t * 0.88 - u * 3.0) * 0.08 + Math.sin(ph - u * 2.4) * 0.13 * m + c.turnLag) * Math.pow(u, 0.9) * (0.25 + 0.75 * awake)
    );
  }

  return { root, anim, cycle: () => cycle };
}

const WALKERS = [
  {
    name: 'sauropod',
    build: buildSauropod,
    count: 2,
    speed: 1.55,
    turn: 0.36,
    stride: 3.6,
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
// 4. Pteranodon:
// Seamless fuselage + cranial crest + long toothless beak + cambered bat-like
// patagium wings with leading-edge wing spars and folding joints.
// ---------------------------------------------------------------------------
const LEG = 0.95;

const SPAN_N = 28;
const CHORD_N = 8;
const SPAR_COL = new THREE.Color(0x4a2f1e);

function createWing(s) {
  const pos = new Float32Array((SPAN_N + 1) * (CHORD_N + 1) * 3);
  const col = [], uv = [], idx = [];
  const inner = new THREE.Color(0xb8845a), outer = new THREE.Color(0x6f452d), c = new THREE.Color();
  for (let i = 0; i <= SPAN_N; i++) {
    for (let j = 0; j <= CHORD_N; j++) {
      const u = i / SPAN_N, v = j / CHORD_N;
      c.copy(inner).lerp(outer, u);
      if (j === 0) c.copy(SPAR_COL);
      else c.multiplyScalar(1 - 0.18 * v + (hash(i * 7.1 + j * 3.3) - 0.5) * 0.08);
      col.push(c.r, c.g, c.b);
      uv.push(u * 2, 1 - v);
    }
  }
  for (let i = 0; i < SPAN_N; i++) {
    for (let j = 0; j < CHORD_N; j++) {
      const a = i * (CHORD_N + 1) + j, b = a + CHORD_N + 1;
      if (s > 0) idx.push(a, b, a + 1, b, b + 1, a + 1);
      else idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, matWing);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const spar = [];
  for (let i = 0; i < 2; i++) {
    const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.065 - i * 0.02, 1, 8), matLid);
    bone.castShadow = true;
    spar.push(bone);
  }
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), tmp = new THREE.Vector3();

  function pose({ phase, amp, fold, bank, t }) {
    let x = 0.28, y = 0.07, z = 0.18;
    const ds = 4.3 / SPAN_N;
    for (let i = 0; i <= SPAN_N; i++) {
      const u = i / SPAN_N;
      const outerPart = smooth(0.35, 0.6, u);
      // The flap wave travels out from the shoulder; the tip trails the root.
      const flap = Math.sin(phase - u * 1.5) * amp * (0.55 + 0.55 * u);
      const dihedral = lerp(flap + 0.12 * (1 - amp) - outerPart * 0.14 + s * bank * 0.18, outerPart ? -0.3 : -0.75, fold);
      const sweep = lerp(0.04 - outerPart * 0.32 + Math.cos(phase - u) * amp * 0.12, outerPart > 0.5 ? 2.75 : -0.45, fold);
      const twist = Math.cos(phase - u * 1.2) * amp * 0.34 * u * (1 - fold);
      const chord = (lerp(1.25, 0.5, smooth(0, 0.45, u)) * (1 - Math.pow(u, 5) * 0.94)) * lerp(1, 0.32, fold);
      for (let j = 0; j <= CHORD_N; j++) {
        const v = j / CHORD_N;
        const camber = Math.sin(v * Math.PI) * 0.1 * (1 - u) * (1 - fold);
        const flutter = Math.sin(t * 17 - u * 9 + v * 5) * 0.018 * v * v * Math.sin(u * Math.PI);
        const k = (i * (CHORD_N + 1) + j) * 3;
        pos[k] = x - v * chord;
        pos[k + 1] = y + camber + flutter + Math.sin(twist) * (0.3 - v) * chord;
        pos[k + 2] = s * (z + (j === 0 ? 0 : Math.sin(u * Math.PI) * 0.02));
      }
      if (i === 0) a.set(x, y, s * z);
      if (i === SPAN_N / 2) {
        b.set(x, y, s * z);
        setBone(spar[0], a, b);
        a.copy(b);
      }
      if (i === SPAN_N) setBone(spar[1], a, b.set(x, y, s * z));
      x += Math.sin(sweep) * Math.cos(dihedral) * ds;
      y += Math.sin(dihedral) * ds;
      z += Math.cos(sweep) * Math.cos(dihedral) * ds;
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  }

  function setBone(bone, from, to) {
    dir.subVectors(to, from);
    const len = dir.length();
    bone.position.copy(tmp.addVectors(from, to).multiplyScalar(0.5));
    bone.scale.set(1, len, 1);
    bone.quaternion.setFromUnitVectors(up, dir.normalize());
  }

  return { s, mesh, spar, pose };
}

function buildPtero() {
  const SKIN = 0xa8693b;
  const BELLY = 0xe2c79a;
  const mA = new THREE.Color(0xb8845a);
  const mB = new THREE.Color(0x825336);
  const root = new THREE.Group();

  // Seamless body -> neck -> skull -> long tapered beak
  const bodyGeo = buildLoftedMesh(
    [
      { x: -1.35, y: -0.02, z: 0, ry: 0.03, rz: 0.03 },
      { x: -0.75, y: 0.0, z: 0, ry: 0.22, rz: 0.22 },
      { x: 0.0, y: 0.02, z: 0, ry: 0.31, rz: 0.29, ridge: 0.06 },
      { x: 0.68, y: 0.08, z: 0, ry: 0.21, rz: 0.19 },
      { x: 1.25, y: 0.26, z: 0, ry: 0.15, rz: 0.13 },
      { x: 1.78, y: 0.36, z: 0, ry: 0.18, rz: 0.15, ridge: 0.05 },
      { x: 2.35, y: 0.32, z: 0, ry: 0.11, rz: 0.09 },
      { x: 3.35, y: 0.26, z: 0, ry: 0.02, rz: 0.02 },
    ],
    16,
    { top: SKIN, belly: BELLY, stripe: 0.12 }
  );
  const bodyMesh = new THREE.Mesh(bodyGeo, matSolid);
  bodyMesh.castShadow = true;
  root.add(bodyMesh);

  // Swept-back cranial crest
  const crestGeo = buildLoftedMesh(
    [
      { x: 1.72, y: 0.44, z: 0, ry: 0.12, rz: 0.04 },
      { x: 1.32, y: 0.68, z: 0, ry: 0.22, rz: 0.03 },
      { x: 0.92, y: 0.86, z: 0, ry: 0.08, rz: 0.015 },
    ],
    12,
    { top: 0xc24c32, belly: 0x8c3420, stripe: 0 }
  );
  const crestMesh = new THREE.Mesh(crestGeo, matSolid);
  crestMesh.castShadow = true;
  root.add(crestMesh);
  const eyes = makeEyePair(1.86, 0.42, 0.13, 0.045, 0xe0a526);
  root.add(eyes);

  const legsG = [];
  for (const sz of [1, -1]) {
    const limb = buildArticulatedLimb({
      upperLen: 0.44,
      lowerLen: 0.44,
      rHip: 0.08,
      rKnee: 0.05,
      rAnkle: 0.035,
      footLen: 0.22,
      footWidth: 0.16,
      toeCount: 3,
      clawLen: 0.07,
      skinColor: SKIN,
      isHind: true,
    });
    limb.hipPivot.position.set(-0.15, -0.16, sz * 0.18);
    root.add(limb.hipPivot);
    legsG.push(limb.hipPivot);
  }

  const wings = [];
  for (const s of [1, -1]) {
    const wing = createWing(s);
    root.add(wing.mesh, ...wing.spar);
    wings.push(wing);
  }

  return { root, wings, legsG, eyes };
}

// ---------------------------------------------------------------------------
export function createDinosaurs(scene) {
  const group = new THREE.Group();
  scene.add(group);

  const walkers = [];
  const fliers = [];
  const events = {
    roars: [],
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
      y: (hF + hB + hR + hL) / 4 - 0.02,
      pitch: clamp(Math.atan2(hF - hB, 2 * hl), -0.5, 0.5),
      roll: clamp(-Math.atan2(hR - hL, 2 * hw), -0.4, 0.4),
    };
  }

  function pickTarget(c) {
    const sp = c.sp;
    // Herd animals tend to drift back toward others of their own kind.
    const mate = sp.name !== 'rex' && walkers.find((o) => o !== c && o.sp === sp);
    for (let k = 0; k < 40; k++) {
      let a = rand(0, TAU);
      let d = rand(25, 90);
      if (mate && k < 15 && Math.hypot(mate.x - c.x, mate.z - c.z) > 30) {
        a = Math.atan2(mate.z - c.z, mate.x - c.x) + rand(-0.4, 0.4);
        d = rand(20, 40);
      }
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
    c.fleeing = false;
    c.stalking = false;
    c.activity = 'graze';
    c.activityT = rand(2, 5);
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
        dt: 0.016,
        look: 0,
        defend: 0,
        turnLag: 0,
        activity: 'graze',
        activityT: rand(1, 4),
        glance: 0,
      };
      const pose = groundPose(c);
      c.y = pose.y;
      walkers.push(c);
    }
  }

  function stepWalker(c, dt, env) {
    const sp = c.sp;
    c.t += dt;
    c.dt = dt;
    const theta0 = c.theta;
    const sleepy = env.light < 0.28;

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

    c.stimulus = damp(c.stimulus ?? 0, 0, 1.35, dt);
    const alertTarget = sleepy
      ? c.stimulus * 0.65
      : clamp(threat + (env.storm ? 0.55 : env.rain * 0.25) + c.stimulus, 0, 1);
    c.alert = damp(c.alert, alertTarget, 3.2, dt);
    c.threatAngle = threat > 0.02 ? Math.atan2(threatDz, threatDx) : c.threatAngle ?? c.theta;
    c.reaction = damp(c.reaction ?? 0, threat, threat > (c.reaction ?? 0) ? 4.5 : 1.4, dt);

    if (c.mode === 'walk') {
      c.walkT -= dt;
      const dist = Math.hypot(c.tx - c.x, c.tz - c.z);
      if (sleepy || env.storm) beginIdle(c, 3);
      else if ((c.stalking && (dist < 22 || (rex === c && walkers.some((o) => o !== c && Math.hypot(o.x - c.x, o.z - c.z) < 22)))) || dist < 4 + sp.radius * 0.3 || c.walkT <= 0) {
        c.stalking = false;
        c.fleeing = false;
        beginIdle(c);
      }
    } else {
      c.idleT -= dt;
      c.idleClock += dt;
      if (sleepy) {
        c.idleT = Math.max(c.idleT, 1);
      } else if (sp.name !== 'rex' && threat > (sp.name === 'sauropod' ? 0.5 : 0.7) && !env.storm && c.alert > 0.5 && c.idleClock > 1.2) {
        const fleeAngle = Math.atan2(threatDz, threatDx);
        const fx = c.x + Math.cos(fleeAngle) * 24;
        const fz = c.z + Math.sin(fleeAngle) * 24;
        if (valid(fx, fz, sp)) {
          c.tx = fx;
          c.tz = fz;
          c.walkT = sp.name === 'triceratops' ? 9 : 14;
          c.mode = 'walk';
          c.fleeing = true;
        }
      } else if (c.idleT <= 0) {
        if (!env.storm && pickTarget(c)) c.mode = 'walk';
        else c.idleT = rand(2, 5);
      }
    }

    // Idle moments alternate between feeding (or sniffing) and looking around.
    c.activityT -= dt;
    if (c.activityT <= 0) {
      c.activity = c.activity === 'graze' ? 'look' : 'graze';
      c.activityT = c.activity === 'graze' ? rand(4, 9) : rand(2, 4.5);
      c.glance = rand(-0.9, 0.9);
    }

    // Triceratops hold their ground: turn the horns toward a close rex.
    const rex = walkers.find((o) => o.sp.name === 'rex');
    const rexD = rex && rex !== c ? Math.hypot(rex.x - c.x, rex.z - c.z) : Infinity;
    const standoff = sp.name === 'triceratops' && !sleepy && rexD < 26 && !c.fleeing;
    c.defend = damp(c.defend, standoff ? 1 : 0, 2.5, dt);
    if (standoff) {
      if (c.mode === 'walk') beginIdle(c, 4);
      c.idleT = Math.max(c.idleT, 1);
      const diff = wrapPi(Math.atan2(rex.z - c.z, rex.x - c.x) - c.theta);
      if (Math.abs(diff) > 0.12) c.theta += clamp(diff, -sp.turn * dt, sp.turn * dt);
    }

    // What is this animal watching? A disturbance first, then a nearby neighbour.
    let focus = c.stimulus > 0.08 ? c.focus : null;
    if (!focus) {
      let best = c.alert > 0.2 ? 40 : 18;
      for (const o of walkers) {
        if (o === c) continue;
        const d = Math.hypot(o.x - c.x, o.z - c.z) * (o.sp.name === 'rex' ? 0.5 : 1);
        if (d < best) { best = d; focus = o; }
      }
    }
    const watching = focus && (c.alert > 0.2 || c.activity === 'look');
    const lookT = watching
      ? clamp(wrapPi(Math.atan2(focus.z - c.z, focus.x - c.x) - c.theta), -1.4, 1.4)
      : c.activity === 'look' ? c.glance : 0;
    c.look = damp(c.look, lookT, 2.2, dt);

    // Predator awareness: the rex notices nearby herbivores and can slowly
    // approach them; it does not teleport or instantly sprint across the map.
    if (sp.name === 'rex' && !sleepy && !env.storm && c.mode === 'idle') {
      let prey = null;
      let preyDist = 34;
      for (const other of walkers) {
        if (other === c || other.sp.name === 'rex') continue;
        const d = Math.hypot(other.x - c.x, other.z - c.z);
        if (d < preyDist) { prey = other; preyDist = d; }
      }
      // Calm interest: approach now and then, stop well short, and just watch.
      if (prey && preyDist > 26 && c.idleClock > 6 && Math.random() < dt * 0.12) {
        c.alert = Math.max(c.alert, 0.28);
        c.tx = prey.x;
        c.tz = prey.z;
        c.walkT = clamp(preyDist / (sp.speed * 0.55), 3, 16);
        c.mode = 'walk';
        c.stalking = true;
      }
    }

    const asleep = sleepy && c.mode === 'idle' && c.speed < 0.2 && threat < 0.2;
    const grazeTarget = c.mode === 'idle' && c.activity === 'graze' && c.alert < 0.35 && c.defend < 0.2 && !asleep ? 1 : 0;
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

    let targetSpeed = 0;
    if (c.mode === 'walk') {
      const want = Math.atan2(c.tz - c.z, c.tx - c.x);
      const diff = wrapPi(want - c.theta);
      const maxTurn = sp.turn * (1 + c.alert * 0.25) * dt;
      c.theta += clamp(diff, -maxTurn, maxTurn);

      const weatherFactor = env.cold * (1 - env.rain * 0.18 - env.gust * 0.12);
      const urgency = c.fleeing && threat > 0.5 ? 1.15 : 1.0;
      targetSpeed =
        sp.speed *
        (c.stalking ? 0.58 : c.fleeing ? 1.18 : 1) *
        c.sv *
        weatherFactor *
        urgency *
        (1 - 0.65 * Math.min(1, Math.abs(diff) / 1.2));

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

    c.m = damp(c.m, Math.min(1, c.speed / sp.speed), 6, dt);
    const turnRate = clamp(wrapPi(c.theta - theta0) / Math.max(dt, 0.001), -1, 1);
    c.turnLag = damp(c.turnLag, turnRate * 0.6, 1.8, dt);

    const pose = groundPose(c);
    c.y = damp(c.y, pose.y, 10, dt);
    c.pitch = damp(c.pitch, pose.pitch, 8, dt);
    c.roll = damp(c.roll, pose.roll, 8, dt);

    c.root.position.set(c.x, c.y, c.z);
    c.root.rotation.set(c.roll, -c.theta, c.pitch, 'YZX');
    c.rig.anim(c);
    // The gait owns the cycle; body motion follows it on the next frame.
    c.phase = c.rig.cycle() * TAU;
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
    animateEyePair(p.rig.eyes, clock, p.ph, p.mode === 'perch' ? 0 : 0.2);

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
      p.launch = 2.5;
      pickFlightTarget(p);
    }
    p.launch = Math.max(0, (p.launch ?? 0) - dt);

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
      p.vy = damp(p.vy, p.launch > 1.5 ? 6 : vyT, 4, dt);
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
      (p.flapping || p.launch > 0 || nearGround || p.vy > p.speed * 0.2 || env.gust > 0.65);
    const ampT = p.mode === 'perch' ? 0 : flap ? 1 : 0.06;
    p.amp = damp(p.amp, ampT, flap ? 7 : 3, dt);
    p.fold = damp(p.fold, p.mode === 'perch' ? 1 : 0, 2.5, dt);
    p.phase = (p.phase + fly.rate * (0.35 + 0.65 * p.amp) * (p.launch > 0 ? 1.45 : 1) * dt * TAU) % TAU;

    const tuckT = p.mode === 'perch' || (p.mode === 'land' && dist < 14) ? 0 : 1;
    p.tuck = damp(p.tuck, tuckT, 3.5, dt);

    for (const wg of wings) wg.pose({ phase: p.phase, amp: p.amp, fold: p.fold, bank: p.bank, t: clock + p.ph });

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
        : clamp(
            Math.atan((p.omega * hs) / 7.5) + env.gust * 0.08 * Math.sin(clock * 3 + p.ph),
            -0.85,
            0.85
          );
    p.bank = damp(p.bank, bankT, 6, dt);

    const bob = -Math.sin(p.phase) * 0.13 * p.amp;
    p.rig.root.position.set(p.x, p.y + bob, p.z);
    p.rig.root.rotation.set(p.bank, -p.theta, p.pitch, 'YZX');
  }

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

  function stimulate(position, radius = 28, intensity = 1, kind = 'disturbance') {
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) return;
    for (const c of walkers) {
      const dx = c.x - position.x;
      const dz = c.z - position.z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const strength = clamp(intensity * (1 - d / radius), 0, 1);
      c.stimulus = Math.max(c.stimulus ?? 0, strength);
      c.alert = Math.max(c.alert, strength);
      c.reaction = Math.max(c.reaction ?? 0, strength);
      c.threatAngle = Math.atan2(dz, dx);
      c.focus = { x: position.x, z: position.z, sp: c.sp };
      if (kind === 'attack' && c.sp.name !== 'rex' && strength > 0.35) {
        const a = Math.atan2(dz, dx);
        const tx = c.x + Math.cos(a) * 28;
        const tz = c.z + Math.sin(a) * 28;
        if (valid(tx, tz, c.sp)) {
          c.tx = tx; c.tz = tz; c.walkT = 12; c.mode = 'walk'; c.fleeing = true;
        }
      }
    }
    for (const f of fliers) {
      const d = Math.hypot(f.x - position.x, f.z - position.z);
      if (d < radius * 1.25 && f.mode === 'perch') {
        f.intent = 'fly'; f.mode = 'fly'; f.perch = null; f.launch = 2.5; pickFlightTarget(f);
      }
    }
  }

  const api = { group, walkers, fliers, events, update, stimulate };
  update(0.016);
  return api;
}