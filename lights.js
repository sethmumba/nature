import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

// One full day = 120 real seconds. Sun driven by time (0-24 hours).
// Sun is up from 06:00 to 18:00; below the horizon at night.
const HOURS_TO_ANGLE = Math.PI / 12;

// Sun elevation (degrees) by hour: below horizon at night, +66 at noon.
function sunAngle(hour) {
  if (hour < 6 || hour > 18) return -10;
  const t = (hour - 6) / 12; // 0 at 6am, 1 at 6pm
  return -10 + 76 * Math.sin(t * Math.PI); // peak +66 at noon
}

function sunPositionVec(hour, radius = 180) {
  const a = sunAngle(hour) * (Math.PI / 180);
  return new THREE.Vector3(-Math.cos(a) * radius, Math.sin(a) * radius, 0);
}

// Warm orange near sunrise/sunset, near-white at noon. Dim at night.
function sunColor(hour) {
  const c = new THREE.Color();
  if (hour < 6 || hour > 18) {
    c.setHex(0x222a3a); // night dim blue
  } else if (hour < 8) {
    c.setHex(0xffaa66).lerp(c.setHex(0xfff1dc), (hour - 6) / 2);
  } else if (hour > 16) {
    c.setHex(0xfff1dc).lerp(c.setHex(0xffaa66), (hour - 16) / 2);
  } else {
    c.setHex(0xfff1dc);
  }
  return c;
}

// Directional light fades to zero below the horizon (day). Moonlight takes over at night.
function sunIntensity(hour) {
  if (hour < 6 || hour > 18) return 0;
  const t = (hour - 6) / 12;
  return 4.5 * Math.sin(t * Math.PI);
}

// Fraction 0 (day) -> 1 (night) based on sun elevation. Cross-fades through dusk/dawn.
function nightFactor(sunElevDeg) {
  return THREE.MathUtils.clamp((6 - sunElevDeg) / 12, 0, 1);
}

// Moon on its own low arc: rises 18:00, 30 deg up at midnight, sets 06:00.
function moonElevation(hour) {
  let h = hour;
  if (h < 6) h += 24;
  if (h < 18 || h > 30) return -10;
  const t = (h - 18) / 12;
  return 30 * Math.sin(t * Math.PI);
}

function moonPositionVec(hour, radius = 220) {
  const e = moonElevation(hour);
  if (e < 0) return null;
  const a = e * (Math.PI / 180);
  // Low arc toward the camera's view (-z), elevated above the horizon.
  return new THREE.Vector3(0, Math.sin(a) * radius, -Math.cos(a) * radius);
}

// Lighting constants
const DAY_HEMI_SKY = 0xcfe2ff;
const DAY_HEMI_GROUND = 0x6b5a40;
const DAY_HEMI_INT = 2.0;
const NIGHT_HEMI_SKY = 0x6f86c9;
const NIGHT_HEMI_GROUND = 0x25304a;
const NIGHT_HEMI_INT = 0.9;
const MOON_COLOR = 0x9db4ff;
const MOON_INT = 1.4;
const DAY_DIR_COLOR = 0xfff1dc;
const NIGHT_SKY_HEX = 0x0b1530;

const STAR_COUNT = 300;

// ---- Sky dome (deep blue night sky) ----
// depthWrite: false so it never occludes the terrain; renderOrder 1 so it is
// drawn after the Sky addon and covers it at night, while still sitting behind
// the terrain (terrain is closer and passes the depth test).
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(1000, 32, 32),
  new THREE.MeshBasicMaterial({ color: NIGHT_SKY_HEX, transparent: true, depthWrite: false })
);
skyDome.renderOrder = 1;
skyDome.material.opacity = 0;

// ---- Stars ----
const starPos = new Float32Array(STAR_COUNT * 3);
for (let i = 0; i < STAR_COUNT; i++) {
  const phi = Math.random() * Math.PI * 2;
  const cosTheta = Math.random() * 2 - 1;
  const sinTheta = Math.sqrt(1 - cosTheta * cosTheta);
  const r = 900;
  starPos[i * 3] = sinTheta * Math.cos(phi) * r;
  starPos[i * 3 + 1] = cosTheta * r;
  starPos[i * 3 + 2] = sinTheta * Math.sin(phi) * r;
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
const stars = new THREE.Points(
  starGeo,
  new THREE.PointsMaterial({ color: 0xffffff, size: 1.5, transparent: true, depthWrite: false })
);
stars.renderOrder = 2;
stars.material.opacity = 0;

const moon = new THREE.Mesh(
  new THREE.SphereGeometry(1.5, 16, 16),
  new THREE.MeshBasicMaterial({ color: MOON_COLOR })
);
moon.visible = false;

export const sunPosition = new THREE.Vector3(-50, 23, 0);
export const moonPosition = new THREE.Vector3();

export function createLights() {
  const hemi = new THREE.HemisphereLight(DAY_HEMI_SKY, DAY_HEMI_GROUND, DAY_HEMI_INT);
  hemi.position.set(0, 50, 0);

  const dir = new THREE.DirectionalLight(DAY_DIR_COLOR, 4.5);
  dir.position.copy(sunPosition).setLength(180);
  dir.target.position.set(0, 0, 0);
  dir.castShadow = true;
  dir.shadow.mapSize.set(2048, 2048);
  dir.shadow.camera.near = 0.5;
  dir.shadow.camera.far = 400;
  dir.shadow.camera.left = -160;
  dir.shadow.camera.right = 160;
  dir.shadow.camera.top = 160;
  dir.shadow.camera.bottom = -160;
  dir.shadow.normalBias = 0.8;

  return { hemi, dir, moon, skyDome, stars };
}

// Update lights, moon, stars and night sky dome for the given hour (0-24).
export function updateLights(hour, camera, { hemi, dir, moon, skyDome, stars }) {
  const sunElev = sunAngle(hour);
  const nf = nightFactor(sunElev);

  const sunPos = sunPositionVec(hour, 180);
  sunPosition.copy(sunPos);

  // Moon on its own arc; visible at night.
  const mPos = moonPositionVec(hour, 220);
  const moonUp = mPos !== null;
  moon.visible = moonUp && nf > 0.02;
  if (mPos) {
    moonPosition.copy(mPos);
    moon.position.copy(mPos);
    moon.lookAt(camera.position);
  }

  // Directional light: cross-fade from sun (day) to moonlight (night).
  const dirPos = new THREE.Vector3().lerpVectors(sunPos, mPos || sunPos, nf);
  dir.position.copy(dirPos).setLength(180);
  dir.target.position.set(0, 0, 0);

  const targetMoon = new THREE.Color(MOON_COLOR);
  dir.color.copy(sunColor(hour)).lerpColors(dir.color, targetMoon, nf);
  dir.intensity = THREE.MathUtils.lerp(sunIntensity(hour), MOON_INT, nf);

  // Hemisphere light: cross-fade day <-> night.
  hemi.intensity = THREE.MathUtils.lerp(DAY_HEMI_INT, NIGHT_HEMI_INT, nf);
  hemi.color.copy(new THREE.Color(DAY_HEMI_SKY)).lerpColors(hemi.color, new THREE.Color(NIGHT_HEMI_SKY), nf);
  hemi.groundColor.copy(new THREE.Color(DAY_HEMI_GROUND)).lerpColors(hemi.groundColor, new THREE.Color(NIGHT_HEMI_GROUND), nf);

  // Cross-fade the deep-blue night sky dome over the Sky addon (no sudden jump).
  skyDome.material.opacity = nf;
  // Stars fade in at night.
  stars.material.opacity = nf * 0.6;
}
