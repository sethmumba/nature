import * as THREE from 'three';
import { state } from './state.js';

const { smoothstep, clamp, lerp } = THREE.MathUtils;

const BASE_HEIGHT = 80;
const TOP_HEIGHT = 165;
const NOISE_SIZE = 96;
// resolution: fraction of screen width and height; steps: samples along each view ray
// lightSteps: samples toward the sun; history: share of earlier frames blended in
const MODES = {
  ultra: {
    resolution: 1.0, history: 0,
    defines: { STEPS: 96, LIGHT_STEPS: 6, LIGHT_SPREAD: '1.25', LIGHT_WEIGHT: '0.48', SKIP: 0 },
  },
  super: {
    resolution: 0.5, history: 0.85,
    defines: { STEPS: 56, LIGHT_STEPS: 4, LIGHT_SPREAD: '2.8', LIGHT_WEIGHT: '1.0', SKIP: 1 },
  },
  premium: {
    resolution: 0.35, history: 0.88,
    defines: { STEPS: 36, LIGHT_STEPS: 2, LIGHT_SPREAD: '7.0', LIGHT_WEIGHT: '3.3', SKIP: 1 },
  },
};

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
uniform float uFrame; // shifts the sample pattern each frame when blending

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

  float stepLen = clamp((end - start) / float(STEPS), 1.5, 14.0);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uFrame * 0.618034);
  float t = start + stepLen * jitter;

  float c = dot(dir, uSunDir);
  float scatter = 0.65 * phase(c, -0.15) + 0.2 * phase(c, 0.65);

  vec3 light = vec3(0.0);
  float trans = 1.0;
  int empty = 0;
  float stride = 1.0;
  for (int i = 0; i < STEPS; i++) {
    if (t > end || trans < 0.02) break;
    vec3 p = cameraPosition + dir * t;
    float d = density(p, true);
    #if SKIP == 1
      if (d > 0.001 && stride > 1.0) {
        // reached a cloud while striding: step back and sample it finely
        t -= stepLen * (stride - 1.0);
        stride = 1.0;
        empty = 0;
        continue;
      }
      empty = d > 0.001 ? 0 : empty + 1;
      stride = empty > 3 ? 2.0 : 1.0;
    #endif
    if (d > 0.001) {
      // how much cloud lies between this point and the sun
      float shadow = 0.0;
      for (int j = 1; j <= LIGHT_STEPS; j++) {
        shadow += density(p + uSunDir * (float(j * j) * LIGHT_SPREAD), true) * float(j) * LIGHT_WEIGHT;
        #if SKIP == 1
          if (shadow > 9.0) break; // already fully shaded
        #endif
      }
      float direct = exp(-shadow * 0.45);
      float h = (p.y - BASE) / (TOP - BASE);
      vec3 col = uSunColor * direct * scatter + mix(uAmbientBottom, uAmbientTop, h);
      col = mix(col, uAmbientTop, smoothstep(250.0, 1200.0, t) * 0.5);
      float a = 1.0 - exp(-d * stepLen * 0.11);
      light += trans * a * col;
      trans *= 1.0 - a;
    }
    t += stepLen * stride;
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

// Blends each new cloud image with earlier ones, following the camera's rotation
const blendShader = /* glsl */ `
uniform sampler2D uCurrent;
uniform sampler2D uHistory;
uniform mat4 uPrevViewProjection;
uniform vec2 uTexel;
uniform float uBlend;
varying vec3 vDir;
void main() {
  vec2 uv = gl_FragCoord.xy * uTexel;
  vec4 now = texture2D(uCurrent, uv);
  // where this part of the sky was on screen in the previous frame
  vec4 clip = uPrevViewProjection * vec4(cameraPosition + normalize(vDir) * 350.0, 1.0);
  vec2 before = clip.xy / clip.w * 0.5 + 0.5;
  float keep = uBlend;
  if (clip.w <= 0.0 || any(lessThan(before, vec2(0.0))) || any(greaterThan(before, vec2(1.0)))) keep = 0.0;
  // limit old colours to the range found nearby now, which prevents ghost trails
  vec4 low = now, high = now;
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      vec4 n = texture2D(uCurrent, uv + vec2(float(x), float(y)) * uTexel);
      low = min(low, n);
      high = max(high, n);
    }
  }
  gl_FragColor = mix(now, clamp(texture2D(uHistory, before), low, high), keep);
}
`;

export function createClouds(scene) {
  const uniforms = {
    uNoise: { value: createNoiseTexture() },
    uCover: { value: 0.5 },
    uOffset: { value: new THREE.Vector2() },
    uMorph: { value: 0 },
    uFrame: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color() },
    uAmbientTop: { value: new THREE.Color() },
    uAmbientBottom: { value: new THREE.Color() },
  };

  // 1) clouds are ray-marched into an off-screen image
  const createTarget = () => new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType, depthBuffer: false,
  });
  const target = createTarget();
  let history = [createTarget(), createTarget()]; // used when blending frames
  let mode = MODES.super;
  let frame = 0;
  let fresh = true; // true when there is no usable earlier image
  const shell = new THREE.SphereGeometry(900, 32, 24);
  const marcher = new THREE.Mesh(shell, new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, defines: { ...mode.defines },
    side: THREE.BackSide, blending: THREE.NoBlending,
    depthTest: false, depthWrite: false, fog: false,
  }));
  marcher.frustumCulled = false;
  const cloudScene = new THREE.Scene();
  cloudScene.add(marcher);

  const blend = {
    uCurrent: { value: target.texture },
    uHistory: { value: null },
    uPrevViewProjection: { value: new THREE.Matrix4() },
    uTexel: { value: new THREE.Vector2() },
    uBlend: { value: 0 },
  };
  const blender = new THREE.Mesh(shell, new THREE.ShaderMaterial({
    uniforms: blend, vertexShader, fragmentShader: blendShader,
    side: THREE.BackSide, blending: THREE.NoBlending,
    depthTest: false, depthWrite: false, fog: false,
  }));
  blender.frustumCulled = false;
  const blendScene = new THREE.Scene();
  blendScene.add(blender);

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
    const width = Math.max(1, Math.round(x * mode.resolution));
    const height = Math.max(1, Math.round(y * mode.resolution));
    if (target.width !== width || target.height !== height) {
      [target, ...history].forEach((t) => t.setSize(width, height));
      fresh = true;
    }
    frame = (frame + 1) % 64;
    uniforms.uFrame.value = mode.history ? frame : 0;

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

    if (mode.history) {
      const [older, next] = history;
      blend.uHistory.value = older.texture;
      blend.uTexel.value.set(1 / width, 1 / height);
      blend.uBlend.value = fresh ? 0 : mode.history;
      renderer.setRenderTarget(next);
      renderer.render(blendScene, camera);
      blend.uPrevViewProjection.value
        .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      screen.uClouds.value = next.texture;
      history = [next, older];
      fresh = false;
    } else {
      screen.uClouds.value = target.texture;
    }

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
    setQuality(name) {
      mode = MODES[name] ?? MODES.super;
      Object.assign(marcher.material.defines, mode.defines);
      marcher.material.needsUpdate = true;
      fresh = true;
    },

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

      // lightning lights up the clouds from within
      const flash = (state.flash || 0) * 2.5;
      uniforms.uAmbientTop.value.r += flash * 0.75;
      uniforms.uAmbientTop.value.g += flash * 0.82;
      uniforms.uAmbientTop.value.b += flash;
      uniforms.uAmbientBottom.value.addScalar(flash * 0.5);

      // follows wind changes smoothly, without the pattern jumping
      const { speed, direction } = state.wind;
      uniforms.uOffset.value.x -= Math.sin(direction) * speed * 2 * dt;
      uniforms.uOffset.value.y -= Math.cos(direction) * speed * 2 * dt;
      uniforms.uMorph.value += dt * 0.0015;
    },
  };
}