import * as THREE from 'three';

// One full day = 120 real seconds. Sun position driven by time (0-24 hours).
// Sun is up from 06:00 to 18:00; below the horizon at night.
const HOURS_TO_ANGLE = Math.PI / 12; // 15 degrees per hour

// Sun elevation angle by hour: -6 at sunrise/sunset edges, +66 at noon.
// 6am -> 0deg, noon -> +66deg, 6pm -> 0deg, night below horizon.
function sunAngle(hour) {
  // 6..18 maps to 0..1 with a smooth arch; outside, below horizon.
  if (hour < 6 || hour > 18) return -10;
  const t = (hour - 6) / 12; // 0 at 6am, 1 at 6pm
  return -10 + 76 * Math.sin(t * Math.PI); // peak +66 at noon
}

// Position on a circle: x = -cos(angle) * radius (east-west), y = sin(angle) * radius.
function sunPositionVec(hour, radius = 180) {
  const a = sunAngle(hour) * (Math.PI / 180);
  return new THREE.Vector3(-Math.cos(a) * radius, Math.sin(a) * radius, 0);
}

// Warm orange near sunrise/sunset, near-white at noon.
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

// Light intensity fades to zero below the horizon.
function sunIntensity(hour) {
  if (hour < 6 || hour > 18) return 0;
  const t = (hour - 6) / 12;
  return 4.5 * Math.sin(t * Math.PI);
}

// Hemisphere light: low but terrain visible at night, fuller by day.
function hemiIntensity(hour) {
  if (hour < 6 || hour > 18) return 0.5;
  const t = (hour - 6) / 12;
  return 0.5 + 1.5 * Math.sin(t * Math.PI);
}

export const sunPosition = new THREE.Vector3(-50, 23, 0);

const moon = new THREE.Mesh(
  new THREE.CircleGeometry(2.5, 32),
  new THREE.MeshBasicMaterial({ color: 0xddddff })
);
moon.visible = false;

export function createLights() {
  const hemi = new THREE.HemisphereLight(0xcfe2ff, 0x6b5a40, 2.0);
  hemi.position.set(0, 50, 0);

  const dir = new THREE.DirectionalLight(0xfff1dc, 4.5);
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

  return { hemi, dir, moon };
}

// Update lights and moon for the given hour (0-24). Call each frame.
export function updateLights(hour, { hemi, dir, moon }) {
  const pos = sunPositionVec(hour, 180);
  sunPosition.copy(pos);
  dir.position.copy(pos).setLength(180);
  dir.color = sunColor(hour);
  dir.intensity = sunIntensity(hour);
  hemi.intensity = hemiIntensity(hour);

  // Moon: visible at night, opposite the sun, dim blue directional feel via hemi tint.
  const night = hour < 6 || hour > 18;
  moon.visible = night;
  if (night) {
    moon.position.copy(pos).negate().setLength(90);
    moon.position.y = Math.abs(pos.y) * 0.5;
    moon.lookAt(0, 0, 0);
  }
}
