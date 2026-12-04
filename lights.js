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

// Where the visible sun is drawn
export const sunPosition = new THREE.Vector3();

export const lightning = {
  active: false,
  flash: 0,   // seconds remaining on current flash
  timer: 0,   // seconds until next possible flash
};

const flat = (opts) => ({
  transparent: true, depthWrite: false, toneMapped: false, fog: false, ...opts,
});

function createStars() {
  const points = [];
  for (let i = 0; i < 1200; i++) {
    const angle = Math.random() * Math.PI * 2;
    const y = 0.02 + Math.random() * 0.98;
    const r = Math.sqrt(1 - y * y);
    points.push(Math.cos(angle) * r * 850, y * 850, Math.sin(angle) * r * 850);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial(
    flat({ color: '#dfe8ff', size: 2, sizeAttenuation: false })));
}

export function createLights() {
  const hemi = new THREE.HemisphereLight(SKY_DAY, GROUND_DAY, 2);
  const dir = new THREE.DirectionalLight(SUN_WHITE, 4.5);

  const disc = new THREE.Mesh(new THREE.SphereGeometry(22, 32, 32),
    new THREE.MeshBasicMaterial(flat({ color: '#eef2ff' })));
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
  const overcast = smoothstep(0.3, 1, cloudCover);
  const sunBase = 4.5 * smoothstep(y, -0.08, 0.3);
  dir.intensity = sunBase * (1 - overcast * 0.7);

  // Light comes from higher up so slopes facing you stay lit
  dir.position.set(-Math.cos(a), y, 0.35).normalize().multiplyScalar(180);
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
  const flash = lightning.active ? 6 : 0;
  dir.intensity += flash;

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
  data.disc.material.opacity = moonFade;
  data.light.position.set(Math.sin(az + 0.9), 0.8, Math.cos(az + 0.9)).multiplyScalar(180);
  data.light.intensity = 2 * moonFade;

  stars.position.copy(camera.position);
  stars.material.opacity = moonFade;
}