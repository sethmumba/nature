import * as THREE from 'three';
import { state } from './state.js';

const { smoothstep, clamp } = THREE.MathUtils;

const CLOUD_COUNT = 24;
const AREA = 420;
const BASE_HEIGHT = 80;
const HEIGHT_SPREAD = 60;

function cloudTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 7; i++) {
    const cx = Math.random() * size;
    const cy = Math.random() * size;
    const r = 50 + Math.random() * 110;
    const alpha = 0.3 + Math.random() * 0.4;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(240, 245, 255, ${alpha})`);
    g.addColorStop(0.45, `rgba(240, 245, 255, ${alpha * 0.4})`);
    g.addColorStop(1, 'rgba(240, 245, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createClouds(scene) {
  const texture = cloudTexture();
  const baseMaterial = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });

  const clouds = [];
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const geo = new THREE.PlaneGeometry(70 + Math.random() * 90, 45 + Math.random() * 60);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, baseMaterial.clone());
    mesh.position.set(
      (Math.random() - 0.5) * AREA,
      BASE_HEIGHT + Math.random() * HEIGHT_SPREAD,
      (Math.random() - 0.5) * AREA,
    );
    mesh.userData = { vx: 0, vz: 0 };
    scene.add(mesh);
    clouds.push(mesh);
  }

  const color = new THREE.Color();

  return {
    update(dt) {
      // Time-of-day tint: night = dim blue-grey, dawn/dusk = warm, day = white.
      const y = Math.sin(((state.hour - 6) / 24) * Math.PI * 2);
      const night = 1 - smoothstep(y, -0.2, 0.02);
      const dusk = 1 - smoothstep(Math.abs(y), 0, 0.35);
      color.set(0xffffff);
      if (night > 0.5) {
        color.lerp(new THREE.Color(0x2a3044), night);
      } else if (dusk > 0) {
        color.lerp(new THREE.Color(0xffb280), dusk * 0.8);
      }

      const cover = state.cloudCover;
      const wind = state.wind;
      const dir = new THREE.Vector2(Math.sin(wind.direction), Math.cos(wind.direction));

      for (const mesh of clouds) {
        const u = mesh.userData;
        if (u.vx === 0 && u.vz === 0) {
          u.vx = dir.x * wind.speed * 0.05;
          u.vz = dir.y * wind.speed * 0.05;
        }
        mesh.position.x += u.vx * dt * 60;
        mesh.position.z += u.vz * dt * 60;
        if (mesh.position.x < -AREA) mesh.position.x += AREA * 2;
        if (mesh.position.x > AREA) mesh.position.x -= AREA * 2;
        if (mesh.position.z < -AREA) mesh.position.z += AREA * 2;
        if (mesh.position.z > AREA) mesh.position.z -= AREA * 2;

        // Amount & darkness follow cloudCover.
        mesh.material.opacity = THREE.MathUtils.clamp(0.1 + cover * 0.7, 0, 1);
        mesh.material.color.copy(color).multiplyScalar(1 - cover * 0.5);
        mesh.material.color.clamp(0, 1);
        mesh.material.needsUpdate = true;
      }
    },
  };
}
