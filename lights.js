import * as THREE from 'three';

const { smoothstep, degToRad } = THREE.MathUtils;
const color = (hex) => new THREE.Color(hex);

const SUN_ORANGE = color('#ff8a3d');
const SUN_WHITE = color('#fff1dc');
const SKY_DAY = color('#cfe2ff');
const SKY_DUSK = color('#ffb98a');
const SKY_NIGHT = color('#8ea6e8');
const GROUND_DAY = color('#6b5a40');
const GROUND_NIGHT = color('#3a4668');

export const sunPosition = new THREE.Vector3(-50, 23, 0);

const flat = (opts) => ({
  transparent: true, depthWrite: false, toneMapped: false, fog: false, ...opts,
});

function createStars() {
  const points = [];
  for (let i = 0; i < 1200; i++) {
    const angle = Math.random() * Math.PI * 2;
    const y = 0.02 + Math.random() * 0.98;
    const r = Math.sqrt(1 - y * y);
    points.push(Math.cos(angle) * r * 360, y * 360, Math.sin(angle) * r * 360);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const stars = new THREE.Points(geo, new THREE.PointsMaterial(
    flat({ color: '#dfe8ff', size: 2, sizeAttenuation: false })));
  stars.renderOrder = 2;
  return stars;
}

export function createLights() {
  const hemi = new THREE.HemisphereLight(SKY_DAY, GROUND_DAY, 2);
  hemi.position.set(0, 50, 0);
  const dir = new THREE.DirectionalLight(SUN_WHITE, 4.5);

  const disc = new THREE.Mesh(new THREE.SphereGeometry(9, 32, 32),
    new THREE.MeshBasicMaterial(flat({ color: '#eef2ff' })));
  disc.renderOrder = 3;
  const moonLight = new THREE.DirectionalLight('#9db4ff', 0);
  const moon = new THREE.Group();
  moon.add(disc, moonLight);
  moon.userData = { disc, light: moonLight, azimuth: null };

  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(380, 32, 16),
    new THREE.MeshBasicMaterial(flat({ color: '#0b1530', side: THREE.BackSide })));
  skyDome.renderOrder = 1;

  return { hemi, dir, moon, skyDome, stars: createStars() };
}

export function updateLights(hour, camera, { hemi, dir, moon, skyDome, stars }) {
  const a = ((hour - 6) / 24) * Math.PI * 2;
  sunPosition.set(-Math.cos(a), Math.sin(a), -0.3).normalize();
  const y = sunPosition.y;

  const night = 1 - smoothstep(y, -0.26, 0.05);
  const twilight = 1 - smoothstep(Math.abs(y), 0, 0.35);

  dir.position.copy(sunPosition).multiplyScalar(180);
  dir.color.lerpColors(SUN_ORANGE, SUN_WHITE, smoothstep(y, 0, 0.45));
  dir.intensity = 4.5 * smoothstep(y, -0.08, 0.3);

  hemi.color.lerpColors(SKY_DAY, SKY_NIGHT, night).lerp(SKY_DUSK, twilight * 0.6);
  hemi.groundColor.lerpColors(GROUND_DAY, GROUND_NIGHT, night);
  hemi.intensity = 2 + 0.5 * night;

  // Moon sits in front of the starting view
  const data = moon.userData;
  if (data.azimuth === null) {
    const view = camera.getWorldDirection(new THREE.Vector3());
    data.azimuth = Math.atan2(view.x, view.z);
  }
  const fromMidnight = ((hour + 12) % 24) - 12;
  const az = data.azimuth + fromMidnight * 0.04;
  const el = degToRad(12 - Math.abs(fromMidnight) * 0.8);
  data.disc.position
    .set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    .multiplyScalar(350)
    .add(camera.position);
  data.disc.material.opacity = night;
  data.light.position.set(Math.sin(az + 0.9), 0.8, Math.cos(az + 0.9)).multiplyScalar(180);
  data.light.intensity = 2 * night;

  skyDome.position.copy(camera.position);
  skyDome.material.opacity = night;
  stars.position.copy(camera.position);
  stars.material.opacity = night;
}