import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { height, riverX } from './terrain.js';
import { state } from './state.js';

const SWAMP = { x: 34, z: -40 };
const SWAMP_R = 40;
// Starting view looks toward (0, -15); keep that clear.
const VIEW = { x: 0, z: -15, r: 80 };

const GRASS = new THREE.Color(0x6aa84f);
const GRASS_DARK = new THREE.Color(0x4f7a38);
const PINE_TRUNK = new THREE.Color(0x5d4037);
const PINE_LEAF = new THREE.Color(0x2d5a27);
const BROAD_TRUNK = new THREE.Color(0x6d4c41);
const BROAD_LEAF = new THREE.Color(0x7fb069);
const DEAD = new THREE.Color(0x8d8075);

const { smoothstep } = THREE.MathUtils;

function withColor(geo, color) {
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function merge(geometries) {
  const geo = mergeGeometries(geometries);
  geo.computeVertexNormals();
  return geo;
}

// ---------- individual tree geometries (base at y = 0) ----------

function pineTree() {
  const parts = [];
  // trunk
  parts.push(withColor(new THREE.CylinderGeometry(0.3, 0.2, 3, 8), PINE_TRUNK));
  // canopy layers (cones)
  for (let i = 0; i < 4; i++) {
    const y = 2.6 + i * 1.6;
    const r = 2.1 - i * 0.45;
    const h = 2.4 - i * 0.4;
    parts.push(withColor(new THREE.ConeGeometry(r, h, 8), PINE_LEAF));
    parts[parts.length - 1].applyMatrix4(new THREE.Matrix4().makeTranslation(0, y + h / 2, 0));
  }
  // move trunk base to y = 0
  parts[0].applyMatrix4(new THREE.Matrix4().makeTranslation(0, 1.5, 0));
  return merge(parts);
}

function broadleafTree() {
  const parts = [];
  parts.push(withColor(new THREE.CylinderGeometry(0.42, 0.28, 4.2, 10), BROAD_TRUNK));
  parts[0].applyMatrix4(new THREE.Matrix4().makeTranslation(0, 2.1, 0));
  parts.push(withColor(new THREE.SphereGeometry(2.4, 12, 10), BROAD_LEAF));
  parts[1].applyMatrix4(new THREE.Matrix4().makeTranslation(0, 6.2, 0));
  return merge(parts);
}

function deadTree() {
  const parts = [];
  parts.push(withColor(new THREE.CylinderGeometry(0.17, 0.12, 5, 6), DEAD));
  parts[0].applyMatrix4(new THREE.Matrix4().makeTranslation(0, 2.5, 0));
  // a couple of dead stub branches
  for (let i = 0; i < 3; i++) {
    const y = 1.5 + i * 1.4;
    const b = withColor(new THREE.CylinderGeometry(0.09, 0.05, 1.1, 5), DEAD);
    b.applyMatrix4(new THREE.Matrix4().makeRotationZ((i - 1) * 0.9));
    b.applyMatrix4(new THREE.Matrix4().makeTranslation(0, y + 0.55, 0));
    parts.push(b);
  }
  return merge(parts);
}

function grassTuft() {
  const parts = [];
  for (let i = 0; i < 7; i++) {
    const w = 0.09;
    const h = 0.4 + Math.random() * 0.35;
    const blade = new THREE.PlaneGeometry(w, h, 1, 3);
    blade.translate(0, h / 2, 0);

    const pos = blade.attributes.position;
    const base = new THREE.Color(i % 2 === 0 ? GRASS : GRASS_DARK);
    const colors = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const t = pos.getY(v) / h;                 // 0 at root, 1 at tip
      pos.setX(v, pos.getX(v) * (1 - t * 0.9));  // taper to a point
      pos.setZ(v, t * t * 0.12);                 // bend forward
      const c = base.clone().multiplyScalar(0.6 + 0.6 * t); // dark root, light tip
      colors[v * 3] = c.r;
      colors[v * 3 + 1] = c.g;
      colors[v * 3 + 2] = c.b;
    }
    blade.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

    blade.rotateY(Math.random() * Math.PI * 2);
    blade.translate((Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3);
    parts.push(blade);
  }
  const geo = mergeGeometries(parts);
  // point all normals up so grass is lit like the ground
  const n = geo.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return geo;
}

function reed() {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.PlaneGeometry(0.06, 1.2, 2, 1);
    blade.rotateY((i / 3) * Math.PI * 2);
    blade.translate(0, 0.6, 0);
    parts.push(withColor(blade, new THREE.Color(0x5a7240)));
  }
  return merge(parts);
}

const TREE_TYPES = {
  pine: { build: pineTree, trunkHeight: 3, fullHeight: 8.5 },
  broadleaf: { build: broadleafTree, trunkHeight: 4.2, fullHeight: 8.6 },
  dead: { build: deadTree, trunkHeight: 5, fullHeight: 5 },
};

function slopeTooSteep(x, z) {
  const step = 1.5;
  const hx = (height(x + step, z) - height(x - step, z)) / (2 * step);
  const hz = (height(x, z + step) - height(x, z - step)) / (2 * step);
  return Math.hypot(hx, hz) > 0.5;
}

function inRiver(x, z) {
  return Math.abs(x - riverX(z)) < 26;
}

function inSwamp(x, z) {
  return Math.hypot(x - SWAMP.x, z - SWAMP.z) < SWAMP_R + 6;
}

function blockingView(x, z) {
  return Math.hypot(x - VIEW.x, z - VIEW.z) < VIEW.r;
}

function tryPlace(rng, x, z, minDistSwamp) {
  const h = height(x, z);
  if (!Number.isFinite(h)) return null;
  if (blockingView(x, z)) return null;
  if (inRiver(x, z)) return null;
  if (inSwamp(x, z)) return null;
  if (slopeTooSteep(x, z)) return null;
  const d = Math.hypot(x - SWAMP.x, z - SWAMP.z);
  if (d < minDistSwamp) return null;
  return { x, z, h };
}

function scatter(rng, zoneX, zoneZ, radius, count, minDistSwamp) {
  const out = [];
  const attempts = count * 25;
  for (let i = 0; i < attempts && out.length < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * radius;
    const x = zoneX + Math.cos(a) * r;
    const z = zoneZ + Math.sin(a) * r;
    const p = tryPlace(rng, x, z, minDistSwamp);
    if (p) out.push(p);
  }
  return out;
}

function clusterPlace(rng, cx, cz, radius, count, minDistSwamp) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * radius;
    const p = tryPlace(rng, cx + Math.cos(a) * r, cz + Math.sin(a) * r, minDistSwamp);
    if (p) out.push(p);
  }
  return out;
}

// ---------- sway shader (trunk bases stay still) ----------

function applySway(mesh) {
  mesh.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uWindSpeed = { value: 0 };
    shader.uniforms.uWindDir = { value: new THREE.Vector2(1, 0) };
    mesh.userData.swayUniforms = shader.uniforms;
    shader.vertexShader = shader.vertexShader
      .replace(
        'void main()',
        `uniform float uTime;
uniform float uWindSpeed;
uniform vec2 uWindDir;
attribute float aSwayBase;
attribute float aSwayTop;
void main()`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vec4 swayWorld = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
float sway = smoothstep( aSwayBase, aSwayTop, swayWorld.y );
float angle = sin( uTime * 3.0 + swayWorld.x * 0.06 + float(gl_InstanceID) * 0.7 ) * uWindSpeed;
vec3 swayOffset = vec3( uWindDir.x, 0.0, uWindDir.y ) * angle * sway * 0.35;
transformed += inverse( mat3( instanceMatrix ) ) * swayOffset;`
      );
  };
}

export function createVegetation(scene) {
  const rng = { seed: 12345 };
  const next = () => {
    rng.seed = (rng.seed * 1103515245 + 12345) & 0x7fffffff;
    return rng.seed / 0x7fffffff;
  };

  const group = new THREE.Group();
  const instanced = [];

  // ---- place trees ----
  const placed = { pine: [], broadleaf: [], dead: [] };

  // forest clusters away from the view
  for (let i = 0; i < 10; i++) {
    const cx = (next() - 0.5) * 460;
    const cz = (next() - 0.5) * 460;
    const radius = 35 + next() * 50;
    const count = 4 + Math.floor(next() * 6);
    const trees = clusterPlace(next(), cx, cz, radius, count, 30);
    for (const t of trees) placed[next() < 0.55 ? 'pine' : 'broadleaf'].push(t);
  }

  // dead swamp trees around the swamp edge (not in water)
  for (let i = 0; i < 22; i++) {
    const a = next() * Math.PI * 2;
    const r = SWAMP_R + 8 + next() * 45;
    const p = tryPlace(next(), SWAMP.x + Math.cos(a) * r, SWAMP.z + Math.sin(a) * r, 0);
    if (p) placed.dead.push(p);
  }

  const treeMeshes = {};
  for (const [type, info] of Object.entries(TREE_TYPES)) {
    const pts = placed[type];
    if (pts.length === 0) continue;
    const geo = info.build();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
    const mesh = new THREE.InstancedMesh(geo, mat, pts.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    applySway(mesh);

    const matrix = new THREE.Matrix4();
    const qs = new THREE.Quaternion();
    const swayBase = new Float32Array(pts.length);
    const swayTop = new Float32Array(pts.length);
    const fullH = info.fullHeight;
    const trunkH = info.trunkHeight;

    pts.forEach((p, i) => {
      const s = 0.7 + next() * 0.7;
      matrix.compose(
        new THREE.Vector3(p.x, p.h, p.z),
        qs.setFromEuler(new THREE.Euler(0, next() * Math.PI * 2, 0)),
        new THREE.Vector3(s, s, s)
      );
      mesh.setMatrixAt(i, matrix);
      swayBase[i] = p.h;
      swayTop[i] = p.h + trunkH * s;
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.geometry.setAttribute('aSwayBase', new THREE.InstancedBufferAttribute(swayBase, 1));
    mesh.geometry.setAttribute('aSwayTop', new THREE.InstancedBufferAttribute(swayTop, 1));

    group.add(mesh);
    treeMeshes[type] = mesh;
  }

  // ---- grass tufts near camera area ----
  const grassPts = scatter(next(), VIEW.x, VIEW.z, 150, 1500, 30);
  {
    const geo = grassTuft();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const mesh = new THREE.InstancedMesh(geo, mat, grassPts.length);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    applySway(mesh);

    const matrix = new THREE.Matrix4();
    const qs = new THREE.Quaternion();
    const swayBase = new Float32Array(grassPts.length);
    const swayTop = new Float32Array(grassPts.length);
    grassPts.forEach((p, i) => {
      const s = 0.6 + next() * 0.5;
      matrix.compose(
        new THREE.Vector3(p.x, p.h, p.z),
        qs.setFromEuler(new THREE.Euler(0, next() * Math.PI * 2, 0)),
        new THREE.Vector3(s, s, s)
      );
      mesh.setMatrixAt(i, matrix);
      swayBase[i] = p.h;
      swayTop[i] = p.h + 0.8 * s;
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.geometry.setAttribute('aSwayBase', new THREE.InstancedBufferAttribute(swayBase, 1));
    mesh.geometry.setAttribute('aSwayTop', new THREE.InstancedBufferAttribute(swayTop, 1));
    group.add(mesh);
    treeMeshes.grass = mesh;
  }

  // ---- reeds around swamp ----
  const reedPts = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 + next() * 0.3;
    const r = SWAMP_R + 5 + next() * 35;
    const p = tryPlace(next(), SWAMP.x + Math.cos(a) * r, SWAMP.z + Math.sin(a) * r, 0);
    if (p) reedPts.push(p);
  }
  {
    const geo = reed();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
    const mesh = new THREE.InstancedMesh(geo, mat, reedPts.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    applySway(mesh);

    const matrix = new THREE.Matrix4();
    const qs = new THREE.Quaternion();
    const swayBase = new Float32Array(reedPts.length);
    const swayTop = new Float32Array(reedPts.length);
    reedPts.forEach((p, i) => {
      const s = 0.8 + next() * 0.5;
      matrix.compose(
        new THREE.Vector3(p.x, p.h, p.z),
        qs.setFromEuler(new THREE.Euler(0, next() * Math.PI * 2, 0)),
        new THREE.Vector3(s, s, s)
      );
      mesh.setMatrixAt(i, matrix);
      swayBase[i] = p.h;
      swayTop[i] = p.h + 1.2 * s;
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.geometry.setAttribute('aSwayBase', new THREE.InstancedBufferAttribute(swayBase, 1));
    mesh.geometry.setAttribute('aSwayTop', new THREE.InstancedBufferAttribute(swayTop, 1));
    group.add(mesh);
    treeMeshes.reeds = mesh;
  }

  scene.add(group);

  const counts = {
    pine: placed.pine.length,
    broadleaf: placed.broadleaf.length,
    dead: placed.dead.length,
    grass: grassPts.length,
    reeds: reedPts.length,
  };

  return {
    group,
    counts,
    update(dt) {
      const m = treeMeshes;
      const w = state.wind;
      const speed = Math.min(Math.max(w.speed, 0), 20);
      const dir = new THREE.Vector2(Math.sin(w.direction), Math.cos(w.direction));
      for (const key of Object.keys(m)) {
        const mesh = m[key];
        if (!mesh) continue;
                const u = mesh.userData.swayUniforms;
        if (!u) continue; // shader not compiled yet
        u.uTime.value += dt;
        u.uWindSpeed.value = speed * 0.06;
        u.uWindDir.value.copy(dir);
      }
    },
  };
}
