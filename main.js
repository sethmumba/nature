import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { state } from './state.js';
import { sunPosition, createLights, updateLights } from './lights.js';
import { createTerrain } from './terrain.js';
import { createCamera } from './camera.js';

const scene = new THREE.Scene();

// Fog disabled per step 1c requirements.
scene.fog = null;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.5;
document.body.appendChild(renderer.domElement);

const { camera, controls } = createCamera(document.body);

// Sky addon, scaled to surround the scene.
const sky = new Sky();
sky.scale.setScalar(1000);
sky.material.uniforms['sunPosition'].value.copy(sunPosition);
// Day sky: less grey, warmer blue.
sky.material.uniforms['turbidity'].value = 2;
sky.material.uniforms['rayleigh'].value = 1.5;
sky.material.uniforms['mieCoefficient'].value = 0.003;
scene.add(sky);

// Night sky dome + stars (cross-faded in at night via updateLights).
const lights = createLights();
scene.add(lights.hemi, lights.dir, lights.moon, lights.skyDome, lights.stars);

scene.add(createTerrain());

// UI
const clockEl = document.getElementById('clock');
const sliderEl = document.getElementById('timeSlider');
const playBtn = document.getElementById('playPause');

function updateUI() {
  clockEl.textContent = state.hour.toFixed(0).toString().padStart(2, '0') + ':00';
  sliderEl.value = state.hour.toFixed(1);
  playBtn.textContent = state.playing ? 'Pause' : 'Play';
}

sliderEl.addEventListener('input', () => {
  state.hour = parseFloat(sliderEl.value);
  state.playing = false;
  updateUI();
});

playBtn.addEventListener('click', () => {
  state.playing = !state.playing;
  updateUI();
});

updateUI();

// ---- Debug panel ----
const d = {
  hour: document.getElementById('d-hour'),
  day: document.getElementById('d-day'),
  season: document.getElementById('d-season'),
  temp: document.getElementById('d-temp'),
  cloud: document.getElementById('d-cloud'),
  rain: document.getElementById('d-rain'),
  wind: document.getElementById('d-wind'),
  soil: document.getElementById('d-soil'),
  river: document.getElementById('d-river'),
  forceSeason: document.getElementById('forceSeason'),
  forceTemp: document.getElementById('forceTemp'),
  forceCloud: document.getElementById('forceCloud'),
  forceWind: document.getElementById('forceWind'),
  forceRain: document.getElementById('forceRain'),
  autoBtn: document.getElementById('debugAuto'),
};

d.forceSeason.addEventListener('change', () => {
  state.forced.season = d.forceSeason.value || null;
});
d.forceTemp.addEventListener('input', () => {
  state.forced.temperature = parseFloat(d.forceTemp.value) || null;
});
d.forceCloud.addEventListener('input', () => {
  state.forced.cloudCover = parseFloat(d.forceCloud.value);
});
d.forceWind.addEventListener('input', () => {
  state.forced.windSpeed = parseFloat(d.forceWind.value);
});
d.forceRain.addEventListener('input', () => {
  state.forced.rain = parseFloat(d.forceRain.value);
});
d.autoBtn.addEventListener('click', () => {
  state.forced.season = null;
  state.forced.temperature = null;
  state.forced.cloudCover = null;
  state.forced.windSpeed = null;
  state.forced.windDirection = null;
  state.forced.rain = null;
  d.forceSeason.value = '';
});

function updateDebug() {
  d.hour.textContent = Math.floor(state.hour).toString().padStart(2, '0') + ':00';
  d.day.textContent = state.day;
  d.season.textContent = state.season;
  d.temp.textContent = state.temperature.toFixed(1) + ' °C';
  d.cloud.textContent = state.cloudCover.toFixed(2);
  d.rain.textContent = state.rain.toFixed(2);
  d.wind.textContent = state.wind.speed.toFixed(1);
  d.soil.textContent = state.soilMoisture.toFixed(2);
  d.river.textContent = state.riverLevel.toFixed(2);
}

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.1);
  state.update(dt);

  updateUI();
  updateDebug();

  updateLights(state.hour, camera, lights);
  sky.material.uniforms['sunPosition'].value.copy(sunPosition);

  controls.update();
  renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
