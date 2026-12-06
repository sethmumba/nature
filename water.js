import * as THREE from 'three';
import { riverX, waterfallPool } from './terrain.js';
import { state } from './state.js';
import { applyWhite } from './whiten.js';

const { smoothstep } = THREE.MathUtils;

const HALF_WIDTH = 12;
const SWAMP_RADIUS = 20;

// across/step: river mesh density (600 / step must be whole); swamp: [around, rings]
const MODES = {
  ultra: { across: 128, step: 0.25, swamp: [192, 80], octaves: 7 },
  super: { across: 48, step: 0.75, swamp: [96, 32], octaves: 6 },
  premium: { across: 32, step: 1.2, swamp: [64, 16], octaves: 4 },
};

/* ---------------------------------- GLSL ---------------------------------- */

// Shared wave field. p = (metres across the channel, metres along it).
const COMMON = /* glsl */ `
uniform float uTime;
uniform float uFlow;
uniform float uWave;
uniform float uCalm;
varying vec2 vWaterP;
varying float vWaterEdge;
varying float vWaterBend;

// Adds one sine wave: x = height, yz = gradient
vec3 waterSine(vec2 p, vec2 dir, float len, float amp, float speed) {
  dir = normalize(dir);
  float k = 6.2831853 / len;
  float a = k * (dot(dir, p) - speed * uTime);
  return vec3(amp * sin(a), dir * (amp * k * cos(a)));
}

// Large swells, shared by vertex displacement and lighting
vec3 waterSwell(vec2 p) {
  vec2 q = p - vec2(0.0, uFlow);
  vec3 w = waterSine(q, vec2( 0.3,  1.0), 7.3, 0.035,  0.5)
         + waterSine(q, vec2(-0.7,  0.8), 4.1, 0.020,  0.7)
         + waterSine(q, vec2( 1.0,  0.35), 2.9, 0.012, -0.6);
  return w * uWave;
}
`;

const FRAGMENT_COMMON = /* glsl */ `
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uSkyTint;
uniform float uFoam;
uniform float uRipple;

float waterHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Value noise with analytic derivatives: x = value, yz = gradient
vec3 waterNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = waterHash(i), b = waterHash(i + vec2(1.0, 0.0));
  float c = waterHash(i + vec2(0.0, 1.0)), d = waterHash(i + vec2(1.0, 1.0));
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y,
              du * (vec2(b - a, c - a) + k * u.yx));
}

// Fine ripples. Detail smaller than a pixel is faded out to stop shimmer.
vec2 waterRippleGrad(vec2 p) {
  vec2 grad = vec2(0.0);
  float freq = 0.55, amp = 0.075;
  float pixel = max(length(fwidth(p)), 0.0001);
  for (int i = 0; i < WATER_OCTAVES; i++) {
    float fi = float(i);
    // water moves faster mid-channel than at the banks
    vec2 drift = vec2(sin(fi * 2.4) * 0.28 * uTime,
                      uFlow * (1.0 + fi * 0.13) + cos(fi * 1.7) * 0.2 * uTime);
    vec3 n = waterNoise((p - drift) * freq + fi * 17.3);
    float keep = 1.0 - smoothstep(0.25, 0.8, pixel * freq);
    grad += n.yz * freq * amp * keep;
    freq *= 1.9;
    amp *= 0.48;
  }
  return grad * uRipple;
}

float waterFoamMask() {
  vec2 p = vWaterP - vec2(0.0, uFlow * 0.6);
  float n = waterNoise(p * 1.3).x * 0.6
          + waterNoise(p * 3.7 + uTime * 0.25).x * 0.4;
  float lap = sin(uTime * 1.3 + vWaterP.y * 0.7) * 0.025;
  float shore = smoothstep(0.70, 0.98, vWaterEdge + lap);
  return smoothstep(0.48, 0.72, n) * shore * uFoam;
}
`;

/* -------------------------------- Material -------------------------------- */

function createWaterMaterial({ shallow, deep, roughness, ripple, wave, foam, opacity }) {
  const material = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, transparent: true, opacity, roughness, metalness: 0, ior: 1.333,
  });
  material.defines.WATER_OCTAVES = MODES.ultra.octaves;
  const uniforms = {
    uTime: { value: 0 },
    uFlow: { value: 0 },
    uCalm: { value: 1 },
    uWave: { value: wave },
    uRipple: { value: ripple },
    uFoam: { value: foam },
    uShallow: { value: new THREE.Color(shallow) },
    uDeep: { value: new THREE.Color(deep) },
    uSkyTint: { value: new THREE.Color(0xa9cbea) },
  };
  return { material, uniforms };
}

// Must run AFTER applyWhite so that its shader changes are kept.
function addWaterShader(material, uniforms) {
  const previousCompile = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey;

  material.onBeforeCompile = function (shader, renderer) {
    previousCompile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aWater; // across (m), edge 0..1, channel bend
        ${COMMON}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWaterP = vec2(aWater.x, (modelMatrix * vec4(position, 1.0)).z);
        vWaterEdge = aWater.y;
        vWaterBend = aWater.z;
        transformed.y += waterSwell(vWaterP).x * uCalm * (1.0 - smoothstep(0.75, 1.0, aWater.y));`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${COMMON}
        ${FRAGMENT_COMMON}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wDepth = 1.0 - smoothstep(0.35, 1.0, vWaterEdge);
        float wFoam = waterFoamMask() * uCalm;
        float wSilt = waterNoise(vWaterP * 0.11 - vec2(0.0, uFlow * 0.11)).x;
        vec3 wColor = mix(uShallow, uDeep, wDepth) * (0.85 + 0.3 * wSilt);
        diffuseColor.rgb *= mix(wColor, vec3(0.78, 0.82, 0.8), wFoam);
        diffuseColor.a *= mix(0.55, 1.0, wDepth);
        diffuseColor.a = max(diffuseColor.a, wFoam);
        diffuseColor.a *= 1.0 - smoothstep(0.96, 1.0, vWaterEdge);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.85, wFoam);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 wGrad = (waterSwell(vWaterP).yz + waterRippleGrad(vWaterP)) * uCalm;
        // convert from channel space to world space around the river bends
        vec3 wNormal = normalize(vec3(-wGrad.x, 1.0, -(wGrad.y - wGrad.x * vWaterBend)));
        normal = normalize((viewMatrix * vec4(wNormal, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float wFresnel = 0.02 + 0.98 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 5.0);
        #ifndef USE_ENVMAP
          // stand-in sky reflection, dims with your ambient/hemisphere light
          reflectedLight.indirectSpecular += irradiance * RECIPROCAL_PI * uSkyTint * wFresnel;
        #endif
        diffuseColor.a = mix(diffuseColor.a, 1.0, wFresnel * smoothstep(0.0, 0.1, 1.0 - vWaterEdge));`);
  };

  material.customProgramCacheKey = function () {
    return previousKey.call(this) + '|water';
  };
}

/* -------------------------------- Geometry -------------------------------- */

function buildRibbon({ across, step }) {
  const rows = 600 / step;
  const positions = [];
  const water = [];
  const uvs = [];
  const indices = [];

  for (let r = 0; r <= rows; r++) {
    const z = 300 - r * step;
    const cx = riverX(z);
    const bend = (riverX(z + 0.5) - riverX(z - 0.5)) / 1.0;
    for (let i = 0; i <= across; i++) {
      const u = i / across;
      const s = (u - 0.5) * 2 * HALF_WIDTH;
      positions.push(cx + s, 0, z);
      // no shoreline foam or fade where the waterfall pool joins the river
      let edge = Math.abs(s) / HALF_WIDTH;
      if (s * waterfallPool.side > 0) {
        const open = 1 - smoothstep(Math.abs(z - waterfallPool.z), 4, 7);
        edge -= Math.max(0, edge - 0.4) * open;
      }
      water.push(s, edge, bend);
      uvs.push(u, r / rows);
      if (r > 0 && i > 0) {
        const d = r * (across + 1) + i;
        const c = d - 1;
        const b = d - (across + 1);
        const a = b - 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aWater', new THREE.Float32BufferAttribute(water, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildSwamp(centerX, [around, rings]) {
  const geo = new THREE.RingGeometry(0, SWAMP_RADIUS, around, rings);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const water = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    water.push(x + centerX, Math.hypot(x, z) / SWAMP_RADIUS, 0);
  }
  geo.setAttribute('aWater', new THREE.Float32BufferAttribute(water, 3));
  return geo;
}

// Waterfall plunge pool: same water as the river, starting at the river's edge.
function buildPool([around, rings]) {
  const { side, z: centreZ, distance, radius } = waterfallPool;
  const geo = new THREE.RingGeometry(0, radius, around, rings);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const water = [];
  for (let i = 0; i < pos.count; i++) {
    const dx = pos.getX(i);
    const dz = pos.getZ(i);
    const z = centreZ + dz;
    const s = Math.max(HALF_WIDTH - 0.05, (riverX(centreZ) - riverX(z)) * side + distance + dx * side);
    // distance is measured from the river centre line, which bends with z
    const x = riverX(z) + s * side;
    pos.setXYZ(i, x, 0, z);
    water.push(s * side, Math.hypot(dx, dz) / radius, 0);
  }
  geo.setAttribute('aWater', new THREE.Float32BufferAttribute(water, 3));
  geo.computeBoundingSphere();
  return geo;
}

/* --------------------------------- Public --------------------------------- */

export function createWater() {
  const riverW = createWaterMaterial({
    shallow: 0x8fc4cc, deep: 0x2f6a6c, roughness: 0.08,
    ripple: 1, wave: 1, foam: 0.85, opacity: 0.94,
  });
  const swampW = createWaterMaterial({
    shallow: 0x5a6330, deep: 0x1c2a12, roughness: 0.16,
    ripple: 0.25, wave: 0.12, foam: 0.15, opacity: 0.96,
  });

  const river = new THREE.Mesh(buildRibbon(MODES.ultra), riverW.material);
  const swamp = new THREE.Mesh(buildSwamp(34, MODES.ultra.swamp), swampW.material);
  swamp.position.set(34, -0.015, -40); // slightly lower to avoid z-fighting

  // Pale the water and stop the flow as ice builds; thaw reverses it.
  applyWhite(river, { slope: false });
  applyWhite(swamp, { slope: false });
  addWaterShader(river.material, riverW.uniforms);
  addWaterShader(swamp.material, swampW.uniforms);

  river.receiveShadow = swamp.receiveShadow = true;

  const pool = new THREE.Mesh(buildPool(MODES.ultra.swamp), river.material);
  pool.userData = river.userData;
  pool.position.y = -0.01;
  pool.receiveShadow = true;

  const group = new THREE.Group();
  group.add(river, swamp, pool);

  let time = 0;
  let flow = 0;

  // meshes are built once per mode, then reused
  const built = { ultra: [river.geometry, swamp.geometry] };
  let current = 'ultra';

  return {
    group,
    river,
    swamp,
    setQuality(name) {
      if (!MODES[name]) name = 'super';
      if (name === current) return;
      current = name;
      const mode = MODES[name];
      built[name] ??= [buildRibbon(mode), buildSwamp(34, mode.swamp)];
      [river.geometry, swamp.geometry] = built[name];
      for (const mesh of [river, swamp]) {
        mesh.material.defines.WATER_OCTAVES = mode.octaves;
        mesh.material.needsUpdate = true;
      }
    },
    update(dt) {
      const level = Number.isFinite(state.riverLevel) ? state.riverLevel : 0.5;
      group.position.y = -2.4 + level;

      const ice = smoothstep(state.ice, 0, 0.6);
      const calm = 1 - ice * 0.95;
      const wind = state.wind.speed;
      river.userData.whiteUniform.value = ice * 0.7;
      swamp.userData.whiteUniform.value = ice * 0.7;

      // Accumulate, so changes in wind or ice never make the pattern jump
      time += dt * (1 - ice);
      flow += dt * (0.7 + wind * 0.08) * (1 - ice);

      riverW.uniforms.uTime.value = swampW.uniforms.uTime.value = time;
      riverW.uniforms.uFlow.value = flow;
      riverW.uniforms.uCalm.value = swampW.uniforms.uCalm.value = calm;
      riverW.uniforms.uRipple.value = 0.7 + wind * 0.06;
      swampW.uniforms.uRipple.value = 0.15 + wind * 0.025;
      riverW.uniforms.uWave.value = 0.7 + wind * 0.07;
      swampW.uniforms.uWave.value = 0.08 + wind * 0.012;
    },
  };
}