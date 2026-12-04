import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { height, riverX } from './terrain.js';
import { state } from './state.js';
import { applyWhite } from './whiten.js';

const SWAMP = { x: 34, z: -40 };
const SWAMP_R = 40;
const VIEW = { x: 0, z: -15, r: 80 };

const SEASON_TINT = {
  spring: { grass: 0x6aa84f, broadleaf: 0x7fb069, pine: 0x2d5a27 },
  summer: { grass: 0x7fb069, broadleaf: 0x5c8a3e, pine: 0x2d5a27 },
  autumn: { grass: 0xb09a4f, broadleaf: 0xb07f4f, pine: 0x2d5a27 },
  winter: { grass: 0x9aa0a8, broadleaf: 0x8d8075, pine: 0x2d5a27 },
};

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

function pineTrunk() {
  return withColor(new THREE.CylinderGeometry(0.3, 0.2, 3, 8), PINE_TRUNK)
    .applyMatrix4(new THREE.Matrix4().makeTranslation(0, 1.5, 0));
}

function pineFoliage() {
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const y = 2.6 + i * 1.6;
    const r = 2.1 - i * 0.45;
    const h = 2.4 - i * 0.4;
    parts.push(withColor(new THREE.ConeGeometry(r, h, 8), PINE_LEAF));
    parts[parts.length - 1].applyMatrix4(new THREE.Matrix4().makeTranslation(0, y + h / 2, 0));
  }
  return merge(parts);
}

function broadleafTrunk() {
  return withColor(new THREE.CylinderGeometry(0.42, 0.28, 4.2, 10), BROAD_TRUNK)
    .applyMatrix4(new THREE.Matrix4().makeTranslation(0, 2.1, 0));
}

function broadleafFoliage() {
  return withColor(new THREE.SphereGeometry(2.4, 12, 10), BROAD_LEAF)
    .applyMatrix4(new THREE.Matrix4().makeTranslation(0, 6.2, 0));
}

function deadTree() {
  const parts = [];
  parts.push(withColor(new THREE.CylinderGeometry(0.17, 0.12, 5, 6), DEAD));
  parts[0].applyMatrix4(new THREE.Matrix4().makeTranslation(0, 2.5, 0));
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
      const t = pos.getY(v) / h;
      pos.setX(v, pos.getX(v) * (1 - t * 0.9));
      pos.setZ(v, t * t * 0.12);
      const c = base.clone().multiplyScalar(0.6 + 0.6 * t);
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
  return mergeGeometries(parts);
}

const TREE_TYPES = {
  pine: { trunk: pineTrunk, foliage: pineFoliage, trunkHeight: 3, fullHeight: 8.5 },
  broadleaf: { trunk: broadleafTrunk, foliage: broadleafFoliage, trunkHeight: 4.2, fullHeight: 8.6 },
  dead: { trunk: deadTree, foliage: null, trunkHeight: 5, fullHeight: 5 },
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
float sway = smoothstep( swayWorld.y, aSwayBase, aSwayTop );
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

  // ---- place trees ----
  const placed = { pine: [], broadleaf: [], dead: [] };

  for (let i = 0; i < 10; i++) {
    const cx = (next() - 0.5) * 460;
    const cz = (next() - 0.5) * 460;
    const radius = 35 + next() * 50;
    const count = 4 + Math.floor(next() * 6);
    const trees = clusterPlace(next(), cx, cz, radius, count, 30);
    for (const t of trees) placed[next() < 0.55 ? 'pine' : 'broadleaf'].push(t);
  }

  for (let i = 0; i < 22; i++) {
    const a = next() * Math.PI * 2;
    const r = SWAMP_R + 8 + next() * 45;
    const p = tryPlace(next(), SWAMP.x + Math.cos(a) * r, SWAMP.z + Math.sin(a) * r, 0);
    if (p) placed.dead.push(p);
  }

  // trunk + foliage instanced meshes (foliage scales independently for bareness)
  const treeMeshes = {};
  const baseMatrices = {}; // type -> Float32Array of flat matrices (bare scale applied in update)
  for (const [type, info] of Object.entries(TREE_TYPES)) {
    const pts = placed[type];
    if (pts.length === 0) continue;

    const trunkGeo = info.trunk();
    const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true });
    const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, pts.length);
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    applySway(trunk);
    applyWhite(trunk);

    let foliage = null;
    if (info.foliage) {
      const geo = info.foliage();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
      foliage = new THREE.InstancedMesh(geo, mat, pts.length);
      foliage.castShadow = true;
      foliage.receiveShadow = true;
      applySway(foliage);
      applyWhite(foliage);
    }

    const matrix = new THREE.Matrix4();
    const qs = new THREE.Quaternion();
    const swayBase = new Float32Array(pts.length);
    const swayTop = new Float32Array(pts.length);
    const base = new Float32Array(pts.length * 16);
    const fullH = info.fullHeight;
    const trunkH = info.trunkHeight;

    pts.forEach((p, i) => {
      const s = 0.7 + next() * 0.7;
      matrix.compose(
        new THREE.Vector3(p.x, p.h, p.z),
        qs.setFromEuler(new THREE.Euler(0, next() * Math.PI * 2, 0)),
        new THREE.Vector3(s, s, s)
      );
      trunk.setMatrixAt(i, matrix);
      swayBase[i] = p.h;
      swayTop[i] = p.h + trunkH * s;
      matrix.toArray(base, i * 16);
      if (foliage) {
        const fMatrix = new THREE.Matrix4().copy(matrix);
        foliage.setMatrixAt(i, fMatrix);
      }
    });
    trunk.instanceMatrix.needsUpdate = true;
    trunk.geometry.setAttribute('aSwayBase', new THREE.InstancedBufferAttribute(swayBase, 1));
    trunk.geometry.setAttribute('aSwayTop', new THREE.InstancedBufferAttribute(swayTop, 1));

    group.add(trunk);
    treeMeshes[type] = { trunk, foliage };
    baseMatrices[type] = base;
    if (foliage) {
      foliage.instanceMatrix.needsUpdate = true;
      group.add(foliage);
    }
  }

  // ---- grass tufts near camera area ----
  const grassPts = scatter(next(), VIEW.x, VIEW.z, 150, 1500, 30);
  const grassMesh = (() => {
    const geo = grassTuft();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const mesh = new THREE.InstancedMesh(geo, mat, grassPts.length);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    applySway(mesh);
    applyWhite(mesh, { slope: true });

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
    return mesh;
  })();

  // ---- reeds around swamp ----
  const reedPts = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 + next() * 0.3;
    const r = SWAMP_R + 5 + next() * 35;
    const p = tryPlace(next(), SWAMP.x + Math.cos(a) * r, SWAMP.z + Math.sin(a) * r, 0);
    if (p) reedPts.push(p);
  }
  const reedMesh = (() => {
    const geo = reed();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
    const mesh = new THREE.InstancedMesh(geo, mat, reedPts.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    applySway(mesh);
    applyWhite(mesh, { slope: true });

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
    return mesh;
  })();

  // ---- falling leaves (instanced, autumn) ----
  const FALLING_LEAVES = 40;
  const leafGeo = new THREE.PlaneGeometry(0.15, 0.2, 1, 1);
  leafGeo.translate(0, 0.1, 0);
  const count = FALLING_LEAVES;
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count);
  const phases = new Float32Array(count);
  const leafPosX = new Float32Array(count);
  const leafPosY = new Float32Array(count);
  const leafPosZ = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 400;
    positions[i * 3 + 1] = Math.random() * 60 + 4;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 400;
    velocities[i] = 1 + Math.random() * 2;
    phases[i] = Math.random() * Math.PI * 2;
    leafPosX[i] = positions[i * 3];
    leafPosY[i] = positions[i * 3 + 1];
    leafPosZ[i] = positions[i * 3 + 2];
  }
  leafGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  leafGeo.setAttribute('velocity', new THREE.InstancedBufferAttribute(velocities, 1));
  leafGeo.setAttribute('phase', new THREE.InstancedBufferAttribute(phases, 1));
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0xb07f4f, transparent: true, side: THREE.DoubleSide,
    depthWrite: false, toneMapped: false,
  });
  const falling = new THREE.InstancedMesh(leafGeo, leafMat, FALLING_LEAVES);
  falling.frustumCulled = false;
  group.add(falling);

  const leafDummy = new THREE.Object3D();
  function resetLeaf(i) {
    leafPosX[i] = (Math.random() - 0.5) * 400;
    leafPosY[i] = 8 + Math.random() * 40;
    leafPosZ[i] = (Math.random() - 0.5) * 400;
    velocities[i] = 1 + Math.random() * 2;
    phases[i] = Math.random() * Math.PI * 2;
  }

  scene.add(group);

  const counts = {
    pine: placed.pine.length,
    broadleaf: placed.broadleaf.length,
    dead: placed.dead.length,
    grass: grassPts.length,
    reeds: reedPts.length,
  };

  // Current (smoothed) seasonal tints, so forced season changes blend smoothly.
  const cur = {
    grass: new THREE.Color(SEASON_TINT.spring.grass),
    broadleaf: new THREE.Color(SEASON_TINT.spring.broadleaf),
    pine: new THREE.Color(SEASON_TINT.spring.pine),
  };

  return {
    group,
    counts,
    update(dt) {
      const m = treeMeshes;
      const w = state.wind;
      const speed = Math.min(Math.max(w.speed, 0), 20);
      const dir = new THREE.Vector2(Math.sin(w.direction), Math.cos(w.direction));

      const setSway = (mesh) => {
        const u = mesh && mesh.userData.swayUniforms;
        if (u) {
          u.uTime.value += dt;
          u.uWindSpeed.value = speed * 0.06;
          u.uWindDir.value.copy(dir);
        }
      };
      for (const entry of Object.values(m)) {
        setSway(entry.trunk);
        setSway(entry.foliage);
      }
      setSway(grassMesh);
      setSway(reedMesh);

      // ---- seasonal colour (smooth blend between seasons) ----
      const season = state.season;
      const target = SEASON_TINT[season] ?? SEASON_TINT.spring;
      const blend = Math.min(dt * 1.5, 1);
      cur.grass.lerpColors(cur.grass, new THREE.Color(target.grass), blend);
      cur.broadleaf.lerpColors(cur.broadleaf, new THREE.Color(target.broadleaf), blend);
      cur.pine.lerpColors(cur.pine, new THREE.Color(target.pine), blend);

      // Broadleaf bareness: bare in winter, full in summer, smooth in between.
      let bareTarget = 0;
      if (season === 'winter') bareTarget = 1;
      else if (season === 'autumn') bareTarget = 0.6;
      else if (season === 'spring') bareTarget = 0.3;

      // ---- snow whitening (shared helper) ----
      const snow = smoothstep(state.snowDepth, 0, 1.2);
      const setWhite = (mesh) => {
        const u = mesh && mesh.userData.whiteUniform;
        if (u) u.value = snow;
      };
      for (const entry of Object.values(m)) {
        setWhite(entry.trunk);
        setWhite(entry.foliage);
      }
      setWhite(grassMesh);
      setWhite(reedMesh);

      // ---- apply colours & bareness ----
      const grassTintU = grassMesh.userData.tintUniform;
      if (grassTintU) grassTintU.value.copy(cur.grass);
      const reedTintU = reedMesh.userData.tintUniform;
      if (reedTintU) reedTintU.value.copy(cur.grass);

      for (const [type, entry] of Object.entries(m)) {
        const tintU = entry.trunk.userData.tintUniform;
        if (tintU) tintU.value.copy(
          type === 'pine' ? cur.pine : type === 'broadleaf' ? cur.broadleaf : new THREE.Color(DEAD));
        const foliage = entry.foliage;
        if (foliage) {
          const ft = foliage.userData.tintUniform;
          if (ft) ft.value.copy(cur[type === 'pine' ? 'pine' : 'broadleaf']);
          if (type === 'broadleaf') {
            const pts = placed.broadleaf;
            const base = baseMatrices.broadleaf;
            const scale = 1 - bareTarget;
            const m4 = new THREE.Matrix4();
            for (let i = 0; i < pts.length; i++) {
              m4.fromArray(base, i * 16);
              m4.scale(new THREE.Vector3(scale, scale, scale));
              foliage.setMatrixAt(i, m4);
            }
            foliage.instanceMatrix.needsUpdate = true;
          }
        }
      }

      // ---- falling leaves (instanced, autumn) ----
      const autumn = season === 'autumn';
      falling.visible = autumn;
      if (autumn) {
        const dummy = new THREE.Object3D();
        const windDir = new THREE.Vector2(Math.sin(w.direction), Math.cos(w.direction));
        for (let i = 0; i < FALLING_LEAVES; i++) {
          leafPosY[i] -= velocities[i] * dt;
          leafPosX[i] += Math.sin(phases[i] + state.hour) * 0.6 * dt;
          leafPosX[i] += windDir.x * 0.5 * dt;
          leafPosZ[i] += windDir.y * 0.5 * dt;
          if (leafPosY[i] < 0) resetLeaf(i);
          dummy.position.set(leafPosX[i], leafPosY[i], leafPosZ[i]);
          dummy.rotation.y = phases[i] + state.hour * 0.5;
          dummy.scale.setScalar(0.6 + Math.random() * 0.8);
          dummy.updateMatrix();
          falling.instanceMatrix.setMatrixAt(i, dummy.matrix);
          positions[i * 3] = leafPosX[i];
          positions[i * 3 + 1] = leafPosY[i];
          positions[i * 3 + 2] = leafPosZ[i];
        }
        falling.instanceMatrix.needsUpdate = true;
        falling.material.opacity = 0.5 + 0.5 * Math.sin(state.hour * 0.3);
      }
    },
  };
}
