import * as THREE from 'three';
import { state, update } from './state.js';
import { sunPosition, createLights, updateLights } from './lights.js';
import { createSky } from './sky.js';
import { createTerrain } from './terrain.js';
import { createCamera } from './camera.js';
import { createWater } from './water.js';
import { createVegetation } from './vegetation.js';
import { createClouds } from './clouds.js';
import { createPrecipitation } from './precipitation.js';
import { createBirds } from './birds.js';

const scene = new THREE.Scene();

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.5;
document.body.appendChild(renderer.domElement);

const { camera, controls } = createCamera(document.body);
camera.far = 3000;
camera.position.set(0, 28, 120);
camera.updateProjectionMatrix();
controls.target.set(0, 18, 0);
controls.maxPolarAngle = Math.PI * 0.49;
controls.maxDistance = 200;
controls.update();

const lights = createLights();
scene.add(lights.hemi, lights.dir, lights.moon, lights.stars);
const updateSky = createSky(scene);
const terrain = createTerrain();
scene.add(terrain);
const water = createWater();
scene.add(water.group);

const veg = createVegetation(scene);
console.log('vegetation counts:', veg.counts);

const clouds = createClouds(scene);
const precipitation = createPrecipitation(scene, camera);
const birds = createBirds(scene);

const el = (id) => document.getElementById(id);

function formatTime(hour) {
  const h = String(Math.floor(hour)).padStart(2, '0');
  const m = String(Math.floor((hour % 1) * 60)).padStart(2, '0');
  return `${h}:${m}`;
}

el('timeSlider').addEventListener('input', (e) => {
  state.hour = parseFloat(e.target.value) % 24;
  state.playing = false;
});
el('playPause').addEventListener('click', () => {
  state.playing = !state.playing;
});

const forceSeason = el('forceSeason');
forceSeason.addEventListener('change', () => {
  const v = forceSeason.value;
  state.forced.season = v && v !== 'auto' ? v : null;
});

const sliders = {
  forceTemp: 'temperature',
  forceCloud: 'cloudCover',
  forceWind: 'windSpeed',
  forceRain: 'rain',
  forceRiver: 'riverLevel',
  forceSnowDepth: 'snowDepth',
};
for (const [id, key] of Object.entries(sliders)) {
  el(id).addEventListener('input', (e) => {
    state.forced[key] = parseFloat(e.target.value);
  });
}

el('debugAuto').addEventListener('click', () => {
  for (const key of Object.keys(state.forced)) state.forced[key] = null;
  forceSeason.selectedIndex = 0;
});

el('btnClear').addEventListener('click', () => {
  state.forced.cloudCover = 0;
  state.forced.rain = 0;
  state.forced.temperature = null;
  state.forced.riverLevel = null;
});
el('btnRain').addEventListener('click', () => {
  state.forced.cloudCover = 1;
  state.forced.rain = 1;
  state.forced.temperature = 10;
});
el('btnStorm').addEventListener('click', () => {
  state.forced.cloudCover = 1;
  state.forced.rain = 1;
  state.forced.windSpeed = 14;
  state.forced.temperature = 8;
});
el('btnSnow').addEventListener('click', () => {
  state.forced.cloudCover = 1;
  state.forced.rain = 1;
  state.forced.temperature = -3;
});

function updateUI() {
  const time = formatTime(state.hour);
  el('clock').textContent = time;
  el('timeSlider').value = state.hour.toFixed(1);
  el('playPause').textContent = state.playing ? 'Pause' : 'Play';
  el('d-hour').textContent = time;
  el('d-day').textContent = state.day;
  el('d-season').textContent = state.season;
  el('d-temp').textContent = `${state.temperature.toFixed(1)} °C`;
  el('d-cloud').textContent = state.cloudCover.toFixed(2);
  el('d-rain').textContent = state.rain.toFixed(2);
  el('d-wind').textContent = state.wind.speed.toFixed(1);
  el('d-soil').textContent = state.soilMoisture.toFixed(2);
  el('d-river').textContent = state.riverLevel.toFixed(2);
  el('d-snowDepth').textContent = state.snowDepth.toFixed(2);
}

const clock = new THREE.Clock();

// Gentle daily camera swing around the view target, initialised from the
// starting hour so it never jumps on first frame.
let lastSwing = Math.sin((state.hour / 24) * Math.PI * 2) * 0.2;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);
  update(dt);
    water.update(dt);
  terrain.userData.whiteUniform.value =
    THREE.MathUtils.smoothstep(state.snowDepth, 0, 1.2);
  veg.update(dt);
  clouds.update(dt);
  precipitation.update(dt);
  birds.update(dt);
  updateUI();
  updateLights(state.hour, camera, lights, state.cloudCover, dt);
  updateSky(state.hour, sunPosition, camera);

  // Camera swing: rotate the camera position around the target once per day.
  const swing = Math.sin((state.hour / 24) * Math.PI * 2) * 0.2;
  camera.position.sub(controls.target)
    .applyAxisAngle(camera.up, swing - lastSwing)
    .add(controls.target);
  lastSwing = swing;

  controls.update();
  renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});