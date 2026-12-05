import * as THREE from 'three';
import { state } from './state.js';

const { smoothstep } = THREE.MathUtils;
const C = (hex) => new THREE.Color(hex);
const TOP = { day: C('#2f6fc4'), dusk: C('#32447c'), night: C('#030814') };
const LOW = { day: C('#b4d4ee'), dusk: C('#f29a68'), night: C('#101a33') };
const SUN = { high: C('#fff6e4'), low: C('#ff7a2e') };

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uLow;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uSunUp;
uniform float uNight;
uniform float uDusk;
uniform float uCover;
uniform vec2 uDrift;
varying vec3 vDir;

float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(vec3(i, 1.0)), hash(vec3(i + vec2(1.0, 0.0), 1.0)), f.x),
             mix(hash(vec3(i + vec2(0.0, 1.0), 1.0)), hash(vec3(i + 1.0, 1.0)), f.x), f.y);
}

float fbm(vec2 p) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += amp * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p;
    amp *= 0.5;
  }
  return sum;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = max(dir.y, 0.0);
  float s = max(dot(dir, uSunDir), 0.0);

  // gradient: the horizon haze falls off quickly, then deepens to the zenith
  vec3 col = mix(uTop, uLow, pow(1.0 - h, 4.0));

  // warm scattering around a low sun, hugging the horizon
  col = mix(col, uSunColor, uDusk * pow(s, 4.0) * pow(1.0 - h, 3.0) * 0.8);

  // the moon and stars come from lights.js

  // sun glow and disc, with a slightly darker rim
  col += uSunColor * (pow(s, 12.0) * 0.12 + pow(s, 180.0) * 0.35 + pow(s, 1500.0) * 0.7) * uSunUp;
  float disc = smoothstep(0.99986, 0.99991, s);
  col = mix(col, uSunColor * (1.1 + 0.5 * smoothstep(0.99991, 1.0, s)), disc * uSunUp);

  // clouds on a flat layer, so they shrink towards the horizon
  vec2 p = dir.xz / (h + 0.12) * 1.4 + uDrift;
  float warp = fbm(p * 0.7);
  float shape = fbm(p + warp * 1.3);
  float cloud = smoothstep(1.0 - uCover, 1.25 - uCover, shape) * smoothstep(0.0, 0.18, dir.y);
  // less cloud towards the sun means that side of the puff is lit
  float toSun = fbm(p + uSunDir.xz * 0.18 + warp * 1.3);
  float lit = clamp(0.55 + (shape - toSun) * 4.0, 0.0, 1.0);
  vec3 shade = mix(uLow, uTop, 0.4) * 0.85;
  vec3 bright = mix(mix(vec3(0.93), uSunColor, 0.25 + 0.65 * uDusk), uLow * 1.8, uNight);
  vec3 cloudCol = mix(shade, bright, lit);
  cloudCol += uSunColor * pow(s, 24.0) * (1.0 - cloud) * 0.8 * uSunUp; // silver lining
  col = mix(col, cloudCol, cloud * 0.95);

  // blend into the fog colour at and below the horizon
  col = mix(uLow, col, smoothstep(0.0, 0.06, dir.y));

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
  // dithering hides colour banding in dark gradients
  gl_FragColor.rgb += (hash(vec3(gl_FragCoord.xy, 3.0)) - 0.5) / 255.0;
}
`;

export function createSky(scene) {
  const uniforms = {
    uTop: { value: new THREE.Color() },
    uLow: { value: new THREE.Color() },
    uSunColor: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunUp: { value: 1 },
    uNight: { value: 0 },
    uDusk: { value: 0 },
    uCover: { value: 0 }, // clouds come from clouds.js
    uDrift: { value: new THREE.Vector2() },
  };

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(950, 48, 32),
    new THREE.ShaderMaterial({
      uniforms, vertexShader, fragmentShader,
      side: THREE.BackSide, fog: false, depthTest: false, depthWrite: false,
    }),
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;

  scene.add(dome);
  scene.fog = new THREE.Fog('#b4d4ee', 200, 500);

  let last = performance.now();

  return function updateSky(hour, sunDir, camera) {
    const y = Math.sin(((hour - 6) / 24) * Math.PI * 2);
    const night = 1 - smoothstep(y, -0.2, 0.02);
    const dusk = 1 - smoothstep(Math.abs(y), 0, 0.45);

    uniforms.uTop.value.copy(TOP.day).lerp(TOP.night, night).lerp(TOP.dusk, dusk * 0.7);
    uniforms.uLow.value.copy(LOW.day).lerp(LOW.night, night).lerp(LOW.dusk, dusk * 0.8);
    uniforms.uSunColor.value.copy(SUN.low).lerp(SUN.high, smoothstep(y, 0.0, 0.5));
    uniforms.uSunDir.value.copy(sunDir).normalize();
    state.sunDir = uniforms.uSunDir.value; // shared with clouds.js
    uniforms.uSunUp.value = smoothstep(y, -0.08, 0.02);
    uniforms.uNight.value = night;
    uniforms.uDusk.value = dusk;
    scene.fog.color.copy(uniforms.uLow.value);

    // clouds drift with the wind; the cap avoids a jump after a hidden tab
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const wind = state.wind?.speed ?? 3;
    uniforms.uDrift.value.x += dt * (0.004 + wind * 0.0018);
    uniforms.uDrift.value.y += dt * (0.002 + wind * 0.0007);

    dome.position.copy(camera.position);
  };
}