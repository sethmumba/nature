import * as THREE from 'three';
import { state } from './state.js';

const { smoothstep, degToRad } = THREE.MathUtils;
const color = (hex) => new THREE.Color(hex);

const SUN_ORANGE = color('#ff8a3d');
const SUN_WHITE = color('#fff1dc');
const SKY_DAY = color('#cfe2ff');
const SKY_DUSK = color('#ffb98a');
const SKY_NIGHT = color('#8ea6e8');
const GROUND_DAY = color('#6b5a40');
const GROUND_NIGHT = color('#3a4668');
const FLASH = color('#dbe6ff');

// Where the visible sun is drawn
export const sunPosition = new THREE.Vector3();

export const lightning = {
  active: false,
  flash: 0,   // seconds remaining on current flash
  timer: 0,   // seconds until next possible flash
};

const SHADOW_SIZE = 4096;
const SHADOW_RANGE = 90; // metres of shadow coverage around the camera

const flat = (opts) => ({
  transparent: true, depthWrite: false, toneMapped: false, fog: false, ...opts,
});

/* ---------- Stars: varied brightness and colour, gently twinkling ---------- */

function createStars() {
  const count = 4000;
  const points = [];
  const seeds = [];
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const y = 0.02 + Math.random() * 0.98;
    const r = Math.sqrt(1 - y * y);
    points.push(Math.cos(angle) * r * 850, y * 850, Math.sin(angle) * r * 850);
    seeds.push(Math.random(), Math.random(), Math.random());
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 3));
  const uniforms = { uOpacity: { value: 0 }, uTime: { value: 0 }, uRatio: { value: 1 } };
  const material = new THREE.ShaderMaterial(flat({
    uniforms,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uRatio;
      varying float vLight;
      varying vec3 vColor;
      void main() {
        float bright = pow(aSeed.x, 5.0); // many faint stars, few bright ones
        float twinkle = 0.85 + 0.15 * sin(uTime * (1.5 + aSeed.y * 4.0) + aSeed.z * 40.0);
        vLight = (0.25 + 0.75 * bright) * twinkle;
        vColor = mix(vec3(0.65, 0.76, 1.0), vec3(1.0, 0.86, 0.68), aSeed.y);
        gl_PointSize = (1.5 + 2.5 * bright) * uRatio;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying float vLight;
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = (1.0 - smoothstep(0.1, 0.5, d)) * vLight * uOpacity;
        gl_FragColor = vec4(vColor, a);
        #include <colorspace_fragment>
      }`,
  }));
  const stars = new THREE.Points(geo, material);
  stars.frustumCulled = false;
  stars.renderOrder = -8; // behind the clouds
  stars.onBeforeRender = (renderer) => {
    uniforms.uRatio.value = renderer.getPixelRatio();
    uniforms.uTime.value = performance.now() / 1000;
  };
  return stars;
}

/* ---------- Moon: procedural seas and craters, with a soft halo ---------- */

function createMoonDisc() {
  const uniforms = { uOpacity: { value: 0 } };
  const material = new THREE.ShaderMaterial(flat({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vLocal;
      varying vec3 vNormalView;
      varying vec3 vView;
      void main() {
        vLocal = normalize(position);
        vNormalView = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vLocal;
      varying vec3 vNormalView;
      varying vec3 vView;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
                       mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
                       mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      void main() {
        float seas = smoothstep(0.42, 0.68, noise(vLocal * 2.3) * 0.7 + noise(vLocal * 5.0) * 0.3);
        float rough = noise(vLocal * 11.0) * 0.6 + noise(vLocal * 27.0) * 0.4;
        vec3 col = mix(vec3(0.86, 0.87, 0.9), vec3(0.36, 0.39, 0.46), seas);
        col *= 0.8 + 0.4 * rough;
        float facing = max(dot(normalize(vNormalView), normalize(vView)), 0.0);
        col *= 0.7 + 0.3 * sqrt(facing); // darker rim
        gl_FragColor = vec4(col, uOpacity * smoothstep(0.0, 0.22, facing));
        #include <colorspace_fragment>
      }`,
  }));
  const disc = new THREE.Mesh(new THREE.SphereGeometry(18, 64, 64), material);
  disc.renderOrder = -7;

  const halo = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), new THREE.ShaderMaterial(flat({
    uniforms,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        // always faces the camera
        vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        mv.xy += position.xy;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float glow = pow(max(1.0 - d, 0.0), 3.0) * 0.35;
        gl_FragColor = vec4(0.45, 0.58, 0.9, glow * uOpacity);
        #include <colorspace_fragment>
      }`,
  })));
  halo.renderOrder = -7.5;
  halo.frustumCulled = false;
  disc.add(halo);
  return disc;
}

export function createLights() {
  const hemi = new THREE.HemisphereLight(SKY_DAY, GROUND_DAY, 2);
  const dir = new THREE.DirectionalLight(SUN_WHITE, 4.5);

  // Soft, high-resolution sun shadows
  dir.castShadow = true;
  dir.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
  Object.assign(dir.shadow.camera, {
    left: -SHADOW_RANGE, right: SHADOW_RANGE, top: SHADOW_RANGE, bottom: -SHADOW_RANGE,
    near: 1, far: 450,
  });
  dir.shadow.camera.updateProjectionMatrix();
  dir.shadow.bias = -0.0002;
  dir.shadow.normalBias = 0.05;
  dir.shadow.radius = 3;

  const disc = createMoonDisc();
  const moonLight = new THREE.DirectionalLight('#9db4ff', 0);
  const moon = new THREE.Group();
  moon.add(disc, moonLight);
  moon.userData = { disc, light: moonLight, azimuth: null };

  return { hemi, dir, moon, stars: createStars() };
}

export function updateLights(hour, camera, { hemi, dir, moon, stars }, cloudCover, dt = 0) {
  const a = ((hour - 6) / 24) * Math.PI * 2;
  const y = Math.sin(a);
  sunPosition.set(-Math.cos(a), y * 0.3, -0.9).normalize();

  const night = 1 - smoothstep(y, -0.26, 0.05);
  const twilight = 1 - smoothstep(Math.abs(y), 0, 0.35);

  // Overcast dims the sun gradually.
  const overcast = smoothstep(cloudCover, 0.3, 1);
  const sunBase = 4.5 * smoothstep(y, -0.08, 0.3);
  dir.intensity = sunBase * (1 - overcast * 0.7);

  // Light comes from higher up so slopes facing you stay lit
  // The shadow area follows the camera, in 2 m steps to reduce shimmering edges
  dir.target.position.set(
    Math.round(camera.position.x / 2) * 2, 0, Math.round(camera.position.z / 2) * 2);
  dir.target.updateMatrixWorld();
  dir.position.set(-Math.cos(a), y, 0.35).normalize().multiplyScalar(180)
    .add(dir.target.position);
  dir.color.lerpColors(SUN_ORANGE, SUN_WHITE, smoothstep(y, 0, 0.45));

  // Overcast greys the sky light gradually.
  const grey = new THREE.Color(0x7a8290);
  hemi.color.lerpColors(SKY_DAY, SKY_NIGHT, night).lerp(SKY_DUSK, twilight * 0.6);
  hemi.color.lerp(grey, overcast * 0.6);
  hemi.groundColor.lerpColors(GROUND_DAY, GROUND_NIGHT, night);
  hemi.intensity = 2 + 0.5 * night;

  // ---- lightning: flashes only when cloudCover > 0.85 and rain > 0.6 ----
  const stormy = cloudCover > 0.85;
  if (stormy && state.rain > 0.6) {
    lightning.timer -= dt;
    if (lightning.timer <= 0 && !lightning.active) {
      if (Math.random() < 0.15) {
        lightning.active = true;
        lightning.flash = 0.06 + Math.random() * 0.12;
      }
      lightning.timer = 0.4 + Math.random() * 2;
    }
  } else {
    lightning.timer = 0;
    lightning.active = false;
  }
  if (lightning.active) {
    lightning.flash -= dt;
    if (lightning.flash <= 0) lightning.active = false;
  }
  // flickers like a real strike instead of switching on and off
  const flash = lightning.active ? 0.35 + Math.random() * 0.65 : 0;
  dir.intensity += flash * 6;
  hemi.intensity += flash * 3;
  hemi.color.lerp(FLASH, flash * 0.7);
  state.flash = flash; // read by clouds.js

  const data = moon.userData;
  if (data.azimuth === null) {
    const view = camera.getWorldDirection(new THREE.Vector3());
    data.azimuth = Math.atan2(view.x, view.z);
  }
  const fromMidnight = ((hour + 12) % 24) - 12;
  const az = data.azimuth + fromMidnight * 0.04;
  const el = degToRad(15 - Math.abs(fromMidnight) * 0.8);
  data.disc.position
    .set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    .multiplyScalar(800)
    .add(camera.position);
  // Cloud cover dims the moon and stars: they fade out as clouds thicken.
  const moonFade = night * (1 - cloudCover * 0.85);
  data.disc.material.uniforms.uOpacity.value = moonFade;
  data.light.position.set(Math.sin(az + 0.9), 0.8, Math.cos(az + 0.9)).multiplyScalar(180);
  data.light.intensity = 2 * moonFade;

  stars.position.copy(camera.position);
  stars.material.uniforms.uOpacity.value = moonFade;
}