import * as THREE from 'three';
import { state } from './state.js';

const { clamp, smoothstep } = THREE.MathUtils;
const RAIN_DROPS = 3000;
const SNOW_FLAKES = 3000;
const AREA = 420;
const TOP_Y = 140;

function dropGeometry(count) {
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * AREA;
    positions[i * 3 + 1] = Math.random() * TOP_Y;
    positions[i * 3 + 2] = (Math.random() - 0.5) * AREA;
    velocities[i] = 0;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('velocity', new THREE.InstancedBufferAttribute(velocities, 1));
  return geo;
}

export function createPrecipitation(scene) {
  // Rain: short blue-white streaks.
  const rainGeo = dropGeometry(RAIN_DROPS);
  const rainMat = new THREE.PointsMaterial({
    color: 0xccd6e8, size: 0.6, transparent: true,
    depthWrite: false, fog: false, toneMapped: false,
  });
  const rain = new THREE.Points(rainGeo, rainMat);
  rain.frustumCulled = false;
  scene.add(rain);

  // Snow: softer, slightly larger white flakes.
  const snowGeo = dropGeometry(SNOW_FLAKES);
  const snowMat = new THREE.PointsMaterial({
    color: 0xeef3fb, size: 1.1, transparent: true,
    depthWrite: false, fog: false, toneMapped: false,
  });
  const snow = new THREE.Points(snowGeo, snowMat);
  snow.frustumCulled = false;
  scene.add(snow);

  const posRain = rainGeo.attributes.position;
  const posSnow = snowGeo.attributes.position;
  const velRain = rainGeo.attributes.velocity;
  const velSnow = snowGeo.attributes.velocity;

  const color = new THREE.Color();
  const dir = new THREE.Vector2();
  const matrix = new THREE.Matrix4();

  return {
    update(dt) {
      const temp = state.temperature;
      const rainAmount = state.rain;
      const cover = state.cloudCover;

      // Rain when > 0°C, snow when <= 0°C. Amount from state.rain.
      const raining = temp > 0 && rainAmount > 0.05;
      const snowing = temp <= 0 && rainAmount > 0.05;
      const amount = clamp(rainAmount, 0, 1);

      // Slant by wind direction.
      const w = state.wind;
      dir.set(Math.sin(w.direction), Math.cos(w.direction));
      const slantX = dir.x * w.speed * 0.04;
      const slantZ = dir.y * w.speed * 0.04;

      const visible = Math.min(cover * amount, 1);
      rain.visible = raining && visible > 0.01;
      snow.visible = snowing && visible > 0.01;

      const fallSpeedRain = 22;
      const fallSpeedSnow = 10;

      if (rain.visible) {
        rain.material.opacity = visible * 0.9;
        rain.material.color.setHex(0xccd6e8);
        const p = posRain.array;
        const v = velRain.array;
        for (let i = 0; i < RAIN_DROPS; i++) {
          p[i * 3 + 1] -= fallSpeedRain * dt;
          p[i * 3] += slantX * dt;
          p[i * 3 + 2] += slantZ * dt;
          if (p[i * 3 + 1] < -4) {
            p[i * 3 + 1] = TOP_Y + Math.random() * 20;
            p[i * 3] = (Math.random() - 0.5) * AREA;
            p[i * 3 + 2] = (Math.random() - 0.5) * AREA;
          }
        }
        posRain.needsUpdate = true;
      }

      if (snow.visible) {
        snow.material.opacity = visible * 0.6;
        // Soft tint at dawn/dusk/night follows sky colour lightly.
        const y = Math.sin(((state.hour - 6) / 24) * Math.PI * 2);
        const night = 1 - smoothstep(y, -0.2, 0.02);
        color.set(0xeef3fb).lerp(new THREE.Color(0x8ea6e8), night);
        snow.material.color.copy(color);
        const p = posSnow.array;
        const v = velSnow.array;
        for (let i = 0; i < SNOW_FLAKES; i++) {
          p[i * 3 + 1] -= fallSpeedSnow * dt;
          p[i * 3] += slantX * 0.5 * dt;
          p[i * 3 + 2] += slantZ * 0.5 * dt;
          // gentle horizontal drift
          p[i * 3] += Math.sin(p[i * 3 + 1] * 0.5 + i) * 0.3 * dt;
          if (p[i * 3 + 1] < -4) {
            p[i * 3 + 1] = TOP_Y + Math.random() * 30;
            p[i * 3] = (Math.random() - 0.5) * AREA;
            p[i * 3 + 2] = (Math.random() - 0.5) * AREA;
          }
        }
        posSnow.needsUpdate = true;
      }
    },
  };
}
