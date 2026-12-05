import * as THREE from 'three';
import { state } from './state.js';

const { smoothstep, clamp, lerp } = THREE.MathUtils;

const BASE_HEIGHT = 80;
const TOP_HEIGHT = 165;
const NOISE_SIZE = 64;
// Quality settings: lower both for more speed
const RESOLUTION = 0.71; // fraction of screen width and height (0.71 = about 50% of pixels)
const STEPS = 24;        // samples along each view ray

// Tileable 3D noise. R = soft billowy shapes, G = fine detail.
function createNoiseTexture() {
  const n = NOISE_SIZE;
  const hash = (x, y, z, s) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ s;
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const fade = (t) => t * t * (3 - 2 * t);
  const noise = (x, y, z, period, seed) => {
    const f = period / n;
    const px = x * f, py = y * f, pz = z * f;
    const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
    const tx = fade(px - ix), ty = fade(py - iy), tz = fade(pz - iz);
    const v = (a, b, c) => hash((ix + a) % period, (iy + b) % period, (iz + c) % period, seed);
    return lerp(
      lerp(lerp(v(0, 0, 0), v(1, 0, 0), tx), lerp(v(0, 1, 0), v(1, 1, 0), tx), ty),
      lerp(lerp(v(0, 0, 1), v(1, 0, 1), tx), lerp(v(0, 1, 1), v(1, 1, 1), tx), ty),
      tz,
    );
  };

  const data = new Uint8Array(n * n * n * 4);
  let i = 0;
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const shape = noise(x, y, z, 4, 1) * 0.57 + noise(x, y, z, 8, 2) * 0.29
          + noise(x, y, z, 16, 3) * 0.14;
        const detail = noise(x, y, z, 16, 4) * 0.65 + noise(x, y, z, 32, 5) * 0.35;
        data[i] = shape * 255;
        data[i + 1] = detail * 255;
        data[i + 3] = 255;
        i += 4;
      }
    }
  }

  const tex = new THREE.Data3DTexture(data, n, n, n);
  tex.format = THREE.RGBAFormat;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  // a shell that is always centred on the camera
  vDir = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp sampler3D;

uniform sampler3D uNoise;
uniform float uCover;
uniform vec2 uOffset;
uniform float uMorph;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientTop;
uniform vec3 uAmbientBottom;
varying vec3 vDir;

const float BASE = ${BASE_HEIGHT.toFixed(1)};
const float TOP = ${TOP_HEIGHT.toFixed(1)};
const int STEPS = ${STEPS};

float density(vec3 p, bool fine) {
  float h = (p.y - BASE) / (TOP - BASE);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  vec3 q = p + vec3(uOffset.x, 0.0, uOffset.y);
  // large-scale weather pattern groups the clouds
  float weather = texture(uNoise, vec3(q.xz / 1100.0, 0.37)).r;
  float shape = texture(uNoise, q / 260.0 + vec3(0.0, uMorph, 0.0)).r;
  // flat bottoms, rounded tops
  float profile = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.35, 1.0, h));
  float d = (shape * 0.75 + weather * 0.25) * mix(0.72, 1.0, profile)
          - mix(0.68, 0.30, uCover);
  if (d <= -0.05 || profile <= 0.0) return 0.0;
  // erode the edges to get wispy detail
  if (fine) d -= (1.0 - texture(uNoise, q / 75.0 - vec3(0.0, uMorph * 3.0, 0.0)).g) * 0.09;
  return clamp(d * 7.0, 0.0, 1.0) * profile;
}

float phase(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5);
}

void main() {
  vec3 dir = normalize(vDir);
  float dy = abs(dir.y) < 0.001 ? 0.001 : dir.y;
  float t0 = (BASE - cameraPosition.y) / dy;
  float t1 = (TOP - cameraPosition.y) / dy;
  float start = max(min(t0, t1), 0.0);
  float end = min(max(t0, t1), 1400.0);
  if (end <= start) discard;

  float stepLen = clamp((end - start) / float(STEPS), 4.0, 24.0);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t = start + stepLen * jitter;

  float c = dot(dir, uSunDir);
  float scatter = 0.65 * phase(c, -0.15) + 0.2 * phase(c, 0.65);

  vec3 light = vec3(0.0);
  float trans = 1.0;
  for (int i = 0; i < STEPS; i++) {
    if (t > end || trans < 0.02) break;
    vec3 p = cameraPosition + dir * t;
    float d = density(p, true);
    if (d > 0.001) {
      // how much cloud lies between this point and the sun
      float shadow = 0.0;
      for (int j = 1; j <= 2; j++) {
        shadow += density(p + uSunDir * (float(j * j) * 7.0), false) * float(j) * 3.3;
      }
      float direct = exp(-shadow * 0.45);
      float h = (p.y - BASE) / (TOP - BASE);
      vec3 col = uSunColor * direct * scatter + mix(uAmbientBottom, uAmbientTop, h);
      col = mix(col, uAmbientTop, smoothstep(250.0, 1200.0, t) * 0.5);
      float a = 1.0 - exp(-d * stepLen * 0.11);
      light += trans * a * col;
      trans *= 1.0 - a;
    }
    t += stepLen;
  }

  // fade into the horizon
  float fade = smoothstep(0.015, 0.16, abs(dir.y));
  float alpha = (1.0 - trans) * fade;
  if (alpha < 0.003) discard;

  // colour is stored multiplied by alpha, so upscaling leaves no dark fringes
  gl_FragColor = vec4(light * fade, alpha);
}
`;

const compositeShader = /* glsl */ `
uniform sampler2D uClouds;
uniform vec2 uScreen;
void main() {
  vec4 c = texture2D(uClouds, gl_FragCoord.xy / uScreen);
  if (c.a < 0.003) discard;
  gl_FragColor = vec4(c.rgb / c.a, c.a);
  #include <colorspace_fragment>
}
`;

export function createClouds(scene) {
  const uniforms = {
    uNoise: { value: createNoiseTexture() },
    uCover: { value: 0.5 },
    uOffset: { value: new THREE.Vector2() },
    uMorph: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color() },
    uAmbientTop: { value: new THREE.Color() },
    uAmbientBottom: { value: new THREE.Color() },
  };

  // 1) clouds are ray-marched into a small off-screen image
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType, depthBuffer: false,
  });
  const shell = new THREE.SphereGeometry(900, 32, 24);
  const marcher = new THREE.Mesh(shell, new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader,
    side: THREE.BackSide, blending: THREE.NoBlending,
    depthTest: false, depthWrite: false, fog: false,
  }));
  marcher.frustumCulled = false;
  const cloudScene = new THREE.Scene();
  cloudScene.add(marcher);

  // 2) that image is then stretched over the sky, behind the terrain
  const screen = { uClouds: { value: target.texture }, uScreen: { value: new THREE.Vector2(1, 1) } };
  const mesh = new THREE.Mesh(shell, new THREE.ShaderMaterial({
    uniforms: screen, vertexShader, fragmentShader: compositeShader,
    transparent: true, side: THREE.BackSide, depthWrite: false, fog: false,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = -5; // before the water and other transparent objects
  scene.add(mesh);

  const clearColor = new THREE.Color();
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    const previous = renderer.getRenderTarget();
    if (previous) screen.uScreen.value.set(previous.width, previous.height);
    else renderer.getDrawingBufferSize(screen.uScreen.value);
    const { x, y } = screen.uScreen.value;
    target.setSize(Math.max(1, Math.round(x * RESOLUTION)), Math.max(1, Math.round(y * RESOLUTION)));

    const xr = renderer.xr.enabled;
    const shadows = renderer.shadowMap.autoUpdate;
    const autoClear = renderer.autoClear;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(clearColor);
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 0);

    renderer.setRenderTarget(target);
    renderer.render(cloudScene, camera);

    renderer.setRenderTarget(previous);
    renderer.setClearColor(clearColor, alpha);
    renderer.autoClear = autoClear;
    renderer.shadowMap.autoUpdate = shadows;
    renderer.xr.enabled = xr;
  };

  const C = (hex) => new THREE.Color(hex);
  const SUN = { high: C('#fff4e2'), low: C('#ff8a45'), moon: C('#26344f') };
  const TOP = { day: C('#a9c4e6'), dusk: C('#7a6f95'), night: C('#0c1222') };
  const BOTTOM = { day: C('#6c7f99'), dusk: C('#5a4456'), night: C('#05080f') };

  return {
    update(dt) {
      const y = Math.sin(((state.hour - 6) / 24) * Math.PI * 2);
      const night = 1 - smoothstep(y, -0.2, 0.02);
      const dusk = 1 - smoothstep(Math.abs(y), 0, 0.4);
      const cover = clamp(Number.isFinite(state.cloudCover) ? state.cloudCover : 0.5, 0, 1);

      // light from the sun by day, from the moon (opposite) by night
      const sun = uniforms.uSunDir.value;
      if (state.sunDir) sun.copy(state.sunDir);
      else sun.set(Math.cos(((state.hour - 6) / 24) * Math.PI * 2), y, 0.3);
      sun.normalize();
      if (night > 0.5) sun.negate();

      const overcast = 1 - smoothstep(cover, 0.6, 1) * 0.6;
      uniforms.uSunColor.value.copy(SUN.low).lerp(SUN.high, smoothstep(y, 0, 0.5))
        .lerp(SUN.moon, night).multiplyScalar(overcast);
      uniforms.uAmbientTop.value.copy(TOP.day).lerp(TOP.dusk, dusk).lerp(TOP.night, night)
        .multiplyScalar(overcast);
      uniforms.uAmbientBottom.value.copy(BOTTOM.day).lerp(BOTTOM.dusk, dusk)
        .lerp(BOTTOM.night, night).multiplyScalar(overcast);
      uniforms.uCover.value = cover;

      // follows wind changes smoothly, without the pattern jumping
      const { speed, direction } = state.wind;
      uniforms.uOffset.value.x -= Math.sin(direction) * speed * 2 * dt;
      uniforms.uOffset.value.y -= Math.cos(direction) * speed * 2 * dt;
      uniforms.uMorph.value += dt * 0.0015;
    },
  };
}