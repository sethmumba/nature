import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { height } from './terrain.js';
import { state } from './state.js';

// ---- Step 7: birds ---------------------------------------------------------
// A small flock of dark, clearly sized silhouettes that circle the valley,
// stay above the terrain, and land / leave gradually in storms, at night and
// in winter — never popping in or out.

const COUNT = 40;                 // about 40 birds
const CENTER = { x: 0, z: -20 };  // valley circle centre (x, z)
const RADIUS = 55;                // orbit radius
const FLAP_RATE = 11;             // wing flaps per second
const FLAP_ANGLE = 1.2;           // radians

// Bird geometry: a cone body (forward = +X, beak at the front) plus a thin
// wing plane in the XZ plane. Built once, shared by all instances.
function buildBirdGeometry() {
  const body = new THREE.ConeGeometry(0.45, 2.6, 10, 1);
  body.rotateZ(Math.PI * 0.5); // axis now along +X (beak forward)

  const wing = new THREE.PlaneGeometry(0.08, 3.4);
  wing.rotateX(-Math.PI * 0.5); // lies in the XZ plane, spans the wingspan

  const setFlap = (geo, value) => {
    const count = geo.attributes.position.count;
    const arr = new Float32Array(count);
    for (let i = 0; i < count; i++) arr[i] = value;
    geo.setAttribute('aFlap', new THREE.Float32BufferAttribute(arr, 1));
  };
  setFlap(body, 0);  // body does not flap
  setFlap(wing, 1);  // wings flap

  const geo = mergeGeometries([body, wing]);
  geo.computeVertexNormals();
  return geo;
}

export function createBirds(scene) {
  const geo = buildBirdGeometry();

  const mat = new THREE.MeshBasicMaterial({
    color: 0x1a1a1a,          // dark silhouette
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  });

  const uTimeUniform = { value: 0 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTimeUniform;
    shader.vertexShader =
      'uniform float uTime;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        // Flap the wings around the bird's local forward (+X) axis, before the
        // instance matrix is applied.
        `vec3 pos = transformed;
float flap = sin(uTime * ${FLAP_RATE} + float(gl_InstanceID) * 1.3) * ${FLAP_ANGLE} * aFlap;
float c = cos(flap), s = sin(flap);
float ny = pos.y * c - pos.z * s;
float nz = pos.y * s + pos.z * c;
pos.y = ny; pos.z = nz;
transformed = (instanceMatrix * vec4(pos, 1.0)).xyz;`
      );
  };

  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const dummy = new THREE.Object3D();
  const dir = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion();

  const birds = [];
  for (let i = 0; i < COUNT; i++) {
    const angle = Math.random() * Math.PI * 2;
    birds.push({
      angle,
      x: CENTER.x + Math.cos(angle) * RADIUS,
      z: CENTER.z + Math.sin(angle) * RADIUS,
      vx: 0,
      vz: 0,
      y: 0,
      active: 0,
      threshold: Math.random(), // each bird activates at a different flock level
    });
  }

  // 0..1: how much of the flock is currently out flying. Drifts toward a
  // target so birds never pop in or out.
  let flockActive = 1;

  return {
    mesh,
    update(dt) {
      // ---- desired flock size ------------------------------------------------
      const winter = state.season === 'winter';
      const stormy = state.rain > 0.6 || state.cloudCover > 0.85;
      const night = state.hour < 6 || state.hour > 18;

      let target = 1;
      if (winter) target = 0.3;      // fewer in winter
      if (stormy || night) target = 0; // shelter / leave in storms and at night

      flockActive += (target - flockActive) * dt * 0.6;
      if (flockActive < 0) flockActive = 0;
      if (flockActive > 1) flockActive = 1;

      // ---- wind push ---------------------------------------------------------
      const w = state.wind;
      const windDir = new THREE.Vector2(Math.sin(w.direction), Math.cos(w.direction));
      const windPush = w.speed * 0.03 * dt;

      // ---- bird positions (for separation) -----------------------------------
      const pos = [];
      for (let i = 0; i < COUNT; i++) {
        const b = birds[i];
        pos.push(new THREE.Vector3(b.x, 0, b.z));
      }

      const sep = [];
      for (let i = 0; i < COUNT; i++) sep.push(new THREE.Vector3());
      const sepDist = 9;
      for (let i = 0; i < COUNT; i++) {
        for (let j = i + 1; j < COUNT; j++) {
          const d = pos[i].distanceTo(pos[j]);
          if (d > 0 && d < sepDist) {
            const diff = pos[i].clone().sub(pos[j]).normalize().divideScalar(d);
            sep[i].add(diff);
            sep[j].sub(diff);
          }
        }
      }

      const time = state.hour; // slow, smoothly-varying bobbing source

      for (let i = 0; i < COUNT; i++) {
        const b = birds[i];

        // ---- active (flying) vs inactive (landed / left) ---------------------
        const eligible = flockActive > b.threshold;
        const goalActive = eligible ? 1 : 0;
        b.active += (goalActive - b.active) * dt * 1.2;
        if (b.active < 0) b.active = 0;
        if (b.active > 1) b.active = 1;

        // ---- simple boid: circle the valley ----------------------------------
        const orbit = b.angle + i * 0.21;
        const tx = CENTER.x + Math.cos(orbit) * RADIUS;
        const tz = CENTER.z + Math.sin(orbit) * RADIUS;

        b.angle += (0.18 + 0.12 * Math.sin(time + i * 0.7)) * dt;

        const dx = tx - b.x;
        const dz = tz - b.z;
        const dist = Math.hypot(dx, dz);
        const inv = dist > 0 ? 1 / Math.max(dist, 0.01) : 0;

        b.vx += dx * inv * 0.5 * dt + sep[i].x * 0.9 * dt + windDir.x * windPush;
        b.vz += dz * inv * 0.5 * dt + sep[i].z * 0.9 * dt + windDir.y * windPush;

        const drag = 1 - 2.2 * dt;
        b.vx *= drag;
        b.vz *= drag;

        b.x += b.vx * dt;
        b.z += b.vz * dt;

        // keep birds from drifting too far from the valley
        const cx = b.x - CENTER.x;
        const cz = b.z - CENTER.z;
        const r = Math.hypot(cx, cz);
        const maxR = RADIUS * 1.5;
        if (r > maxR) {
          const s = maxR / r;
          b.x = CENTER.x + cx * s;
          b.z = CENTER.z + cz * s;
        }

        // ---- stay above the terrain -----------------------------------------
        const h = height(b.x, b.z);
        const flyH = h + 7 + 10 * b.active + Math.sin(time * 2.5 + i) * 1.5;
        b.y += (flyH - b.y) * dt * 2.0;

        // ---- instance matrix: position, heading, scale -----------------------
        const speed = Math.hypot(b.vx, b.vz);
        dummy.position.set(b.x, b.y, b.z);
        dummy.scale.setScalar(b.active); // 0 = invisible (left / landed)

        if (speed > 0.01) {
          dir.set(b.vx, 0, b.vz).normalize();
          quat.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir); // beak (+X) into travel
          dummy.quaternion.copy(quat);
        }
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }

      mesh.instanceMatrix.needsUpdate = true;
      uTimeUniform.value += dt;
    },
  };
}
