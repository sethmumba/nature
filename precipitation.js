import * as THREE from 'three';
import { state } from './state.js';

const { clamp, smoothstep } = THREE.MathUtils;
const RAIN_DROPS = 2500;
const SNOW_FLAKES = 2500;
const AREA = 160;      // half-width of the precipitation cylinder around the camera
const TOP_Y = 150;
const FALL_Y = -6;

// ---- Rain as short wind-slanting streaks (LineSegments), not square dots ----
function buildRain(count) {
  const positions = new Float32Array(count * 2 * 3); // two vertices per segment
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

// ---- Snow: round soft flakes ----
function dropGeometry(count) {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 420;
    positions[i * 3 + 1] = Math.random() * 140;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 420;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

export function createPrecipitation(scene, camera) {
  // Rain: short blue-white streaks.
  const rainGeo = buildRain(RAIN_DROPS);
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xccd6e8, transparent: true, depthWrite: false,
    fog: false, toneMapped: false,
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  scene.add(rain);

  // Snow: softer, slightly larger white flakes (Points are naturally round).
  const snowGeo = dropGeometry(SNOW_FLAKES);
  const snowMat = new THREE.PointsMaterial({
    color: 0xeef3fb, size: 3, transparent: true, sizeAttenuation: false,
    depthWrite: false, fog: false, toneMapped: false,
  });
  const snow = new THREE.Points(snowGeo, snowMat);
  snow.frustumCulled = false;
  scene.add(snow);

  const posRain = rainGeo.attributes.position;
  const posSnow = snowGeo.attributes.position;

  // Base (head) position of each streak / flake, reset near the camera when it falls out.
  const baseRain = new Float32Array(RAIN_DROPS * 3);
  const baseSnow = new Float32Array(SNOW_FLAKES * 3);

  function initRain(i, cx, cz) {
    baseRain[i * 3] = cx + (Math.random() - 0.5) * AREA;
    baseRain[i * 3 + 1] = TOP_Y + Math.random() * 40;
    baseRain[i * 3 + 2] = cz + (Math.random() - 0.5) * AREA;
  }
  function initSnow(i, cx, cz) {
    baseSnow[i * 3] = cx + (Math.random() - 0.5) * AREA;
    baseSnow[i * 3 + 1] = TOP_Y + Math.random() * 60;
    baseSnow[i * 3 + 2] = cz + (Math.random() - 0.5) * AREA;
  }

    // First fill: spread through the whole height so it shows at once
  for (let i = 0; i < RAIN_DROPS; i++) {
    initRain(i, 0, 40);
    baseRain[i * 3 + 1] = Math.random() * TOP_Y;
  }
  for (let i = 0; i < SNOW_FLAKES; i++) {
    initSnow(i, 0, 40);
    baseSnow[i * 3 + 1] = Math.random() * TOP_Y;
  }

  const color = new THREE.Color();
  const dir = new THREE.Vector2();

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
      const slantX = dir.x * w.speed * 0.05;
      const slantZ = dir.y * w.speed * 0.05;

      const visible = Math.min(cover * amount, 1);
      rain.visible = raining && visible > 0.01;
      snow.visible = snowing && visible > 0.01;

      const cx = camera.position.x;
      const cz = camera.position.z;

      if (rain.visible) {
        rain.material.opacity = visible * 0.9;
        rain.material.color.setHex(0xccd6e8);
        const p = posRain.array;
        const b = baseRain;
        const fallSpeed = 26;
        const streakLen = 2.0;
        for (let i = 0; i < RAIN_DROPS; i++) {
          let x = b[i * 3];
          let y = b[i * 3 + 1];
          let z = b[i * 3 + 2];
          y -= fallSpeed * dt;
          x += slantX * dt;
          z += slantZ * dt;
          if (y < FALL_Y) {
            initRain(i, cx, cz);
            x = b[i * 3]; y = b[i * 3 + 1]; z = b[i * 3 + 2];
          }
          // head at (x, y, z), tail slanted up and back along the fall direction.
          const tx = x - slantX * streakLen;
          const ty = y + streakLen * 0.9;
          const tz = z - slantZ * streakLen;
          b[i * 3] = x; b[i * 3 + 1] = y; b[i * 3 + 2] = z;
          p[i * 6] = x; p[i * 6 + 1] = y; p[i * 6 + 2] = z;
          p[i * 6 + 3] = tx; p[i * 6 + 4] = ty; p[i * 6 + 5] = tz;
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
        const b = baseSnow;
        const fallSpeed = 10;
        for (let i = 0; i < SNOW_FLAKES; i++) {
          let x = b[i * 3];
          let y = b[i * 3 + 1];
          let z = b[i * 3 + 2];
          y -= fallSpeed * dt;
          x += slantX * 0.5 * dt;
          z += slantZ * 0.5 * dt;
          // gentle horizontal drift
          x += Math.sin(y * 0.5 + i) * 0.3 * dt;
          if (y < FALL_Y) {
            initSnow(i, cx, cz);
            x = b[i * 3]; y = b[i * 3 + 1]; z = b[i * 3 + 2];
          }
          b[i * 3] = x; b[i * 3 + 1] = y; b[i * 3 + 2] = z;
          p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z;
        }
        posSnow.needsUpdate = true;
      }
    },
  };
}
