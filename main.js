import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { time } from './time.js';
import { sunPosition, createLights, updateLights } from './lights.js';
import { createTerrain } from './terrain.js';
import { createCamera } from './camera.js';

const scene = new THREE.Scene();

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
scene.add(sky);

scene.add(createTerrain());
const lights = createLights();
scene.add(lights.hemi, lights.dir, lights.moon);

// UI
const clockEl = document.getElementById('clock');
const sliderEl = document.getElementById('timeSlider');
const playBtn = document.getElementById('playPause');

function updateUI() {
  clockEl.textContent = time.format();
  sliderEl.value = time.hour.toFixed(1);
  playBtn.textContent = time.playing ? 'Pause' : 'Play';
}

sliderEl.addEventListener('input', () => {
  time.hour = parseFloat(sliderEl.value);
  time.playing = false;
  updateUI();
});

playBtn.addEventListener('click', () => {
  time.playing = !time.playing;
  updateUI();
});

updateUI();

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.1);
  time.update(dt);

  updateLights(time.hour, lights);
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
