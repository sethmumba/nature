import * as THREE from 'three';
import { state } from './state.js';

const { clamp, smoothstep, euclideanModulo } = THREE.MathUtils;

const RAIN_DROPS = 16000;
const SNOW_FLAKES = 12000;
const RAIN_BOX = new THREE.Vector3(70, 45, 70); // volume that follows the camera
const SNOW_BOX = new THREE.Vector3(80, 40, 80);

// Four random numbers per particle
function seeds(count) {
  const data = new Float32Array(count * 4);
  for (let i = 0; i < data.length; i++) data[i] = Math.random();
  return data;
}

// Places each particle in a box around the camera, wrapping at the sides
const WRAP = /* glsl */ `
uniform vec3 uBox;
uniform vec3 uOffset;
vec3 wrapAround(vec3 seed, float speed) {
  vec3 p = seed * uBox + uOffset * speed;
  return mod(p - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5 + cameraPosition;
}
float edgeFade(vec3 p) {
  vec3 d = abs(p - cameraPosition) / (uBox * 0.5);
  return 1.0 - smoothstep(0.7, 1.0, max(d.x, max(d.y, d.z)));
}
`;

/* ---------- Rain: thin motion-blurred streaks that always face the camera ---------- */

const rainVertex = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uVelocity;
varying vec2 vUv;
varying float vAlpha;
${WRAP}
void main() {
  // offsets are whole multiples of the box, so differing speeds wrap cleanly
  float speed = aSeed.w < 0.5 ? 1.0 : 2.0;
  vec3 head = wrapAround(aSeed.xyz, speed);
  vec3 fall = normalize(uVelocity);
  float dist = length(head - cameraPosition);
  float len = mix(0.7, 1.5, fract(aSeed.w * 7.31));
  float width = max(0.018, dist * 0.0013); // keeps far drops from flickering
  vec3 side = normalize(cross(fall, head - cameraPosition) + vec3(0.0001, 0.0, 0.0));
  vec3 world = head - fall * len * uv.y + side * position.x * width;
  vUv = uv;
  vAlpha = edgeFade(head) * smoothstep(0.8, 4.0, dist) * mix(0.45, 1.0, fract(aSeed.w * 13.7));
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const rainFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float along = smoothstep(0.0, 0.12, vUv.y) * (1.0 - vUv.y); // bright head, fading tail
  float a = across * along * vAlpha * uOpacity;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}
`;

/* ---------- Snow: soft flakes with perspective size and fluttering ---------- */

const snowVertex = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform float uHeight;
varying float vAlpha;
${WRAP}
void main() {
  float speed = aSeed.w < 0.5 ? 1.0 : 2.0;
  vec3 p = wrapAround(aSeed.xyz, speed);
  float phase = aSeed.w * 62.8;
  p.x += sin(uTime * (0.7 + aSeed.x) + phase) * 0.45;
  p.z += cos(uTime * (0.6 + aSeed.z) + phase) * 0.45;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float size = mix(0.06, 0.16, fract(aSeed.w * 9.17));
  float px = size * projectionMatrix[1][1] * uHeight * 0.5 / max(-mv.z, 0.1);
  gl_PointSize = clamp(px, 1.5, 24.0);
  vAlpha = edgeFade(p) * smoothstep(0.6, 3.0, -mv.z) * min(px / 1.5, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const snowFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
void main() {
  float a = (1.0 - smoothstep(0.15, 0.5, length(gl_PointCoord - 0.5))) * vAlpha * uOpacity;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}
`;

function createMaterial(vertexShader, fragmentShader, box, extra) {
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      uBox: { value: box },
      uOffset: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Color() },
      uOpacity: { value: 0 },
      ...extra,
    },
  });
}

// camera is kept in the signature for compatibility; the shaders read it directly
export function createPrecipitation(scene, camera) {
  const quad = new THREE.PlaneGeometry(1, 1);
  const rainGeo = new THREE.InstancedBufferGeometry();
  rainGeo.index = quad.index;
  rainGeo.setAttribute('position', quad.attributes.position);
  rainGeo.setAttribute('uv', quad.attributes.uv);
  rainGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds(RAIN_DROPS), 4));
  const rainMat = createMaterial(rainVertex, rainFragment, RAIN_BOX, {
    uVelocity: { value: new THREE.Vector3(0, -1, 0) },
  });
  const rain = new THREE.Mesh(rainGeo, rainMat);

  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(SNOW_FLAKES * 3), 3));
  snowGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds(SNOW_FLAKES), 4));
  const snowMat = createMaterial(snowVertex, snowFragment, SNOW_BOX, {
    uTime: { value: 0 },
    uHeight: { value: 1000 },
  });
  const snow = new THREE.Points(snowGeo, snowMat);
  const size = new THREE.Vector2();
  snow.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    snowMat.uniforms.uHeight.value = target ? target.height : renderer.getDrawingBufferSize(size).y;
  };

  for (const object of [rain, snow]) {
    object.frustumCulled = false;
    object.renderOrder = 10; // after water and clouds
    object.visible = false;
    scene.add(object);
  }

  const RAIN_DAY = new THREE.Color(0xc4d0e0);
  const RAIN_NIGHT = new THREE.Color(0x56637f);
  const SNOW_DAY = new THREE.Color(0xf4f7fc);
  const SNOW_NIGHT = new THREE.Color(0x8e9fcb);

  const velocity = new THREE.Vector3();
  let amount = 0;
  let time = 0;

  function advance(offset, box, v, dt) {
    offset.x = euclideanModulo(offset.x + v.x * dt, box.x);
    offset.y = euclideanModulo(offset.y + v.y * dt, box.y);
    offset.z = euclideanModulo(offset.z + v.z * dt, box.z);
  }

  return {
    update(dt) {
      const target = state.rain > 0.05
        ? clamp(Math.min(state.cloudCover * state.rain, 1), 0, 1) : 0;
      // showers build up and die down gradually
      amount += (target - amount) * (1 - Math.exp(-dt * 0.8));

      const y = Math.sin(((state.hour - 6) / 24) * Math.PI * 2);
      const night = 1 - smoothstep(y, -0.2, 0.02);
      const { speed, direction } = state.wind;
      const windX = Math.sin(direction) * speed;
      const windZ = Math.cos(direction) * speed;
      const snowing = state.temperature <= 0;
      const visible = amount > 0.01;
      // heavier weather means more particles, not just more opaque ones
      const density = Math.sqrt(amount);

      rain.visible = visible && !snowing;
      snow.visible = visible && snowing;
      time += dt;

      if (rain.visible) {
        velocity.set(windX * 0.7, -24, windZ * 0.7);
        rainMat.uniforms.uVelocity.value.copy(velocity);
        advance(rainMat.uniforms.uOffset.value, RAIN_BOX, velocity, dt);
        rainMat.uniforms.uColor.value.copy(RAIN_DAY).lerp(RAIN_NIGHT, night);
        rainMat.uniforms.uOpacity.value = 0.25 + 0.4 * amount;
        rainGeo.instanceCount = Math.ceil(RAIN_DROPS * density);
      }

      if (snow.visible) {
        velocity.set(windX * 0.45, -2.2, windZ * 0.45);
        advance(snowMat.uniforms.uOffset.value, SNOW_BOX, velocity, dt);
        snowMat.uniforms.uTime.value = time;
        snowMat.uniforms.uColor.value.copy(SNOW_DAY).lerp(SNOW_NIGHT, night);
        snowMat.uniforms.uOpacity.value = 0.55 + 0.35 * amount;
        snowGeo.setDrawRange(0, Math.ceil(SNOW_FLAKES * density));
      }
    },
  };
}