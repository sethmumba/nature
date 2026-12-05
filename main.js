import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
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
import { createDinosaurs } from './dinosaurs.js';
import { createAudio } from './audio.js';
import { persistWorld } from './persist.js';
import { createSurroundings, createGroundGuard } from './surroundings.js';

const scene = new THREE.Scene();

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.6;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const { camera, controls } = createCamera(renderer.domElement);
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
const surroundings = createSurroundings(terrain);
scene.add(surroundings);
const keepAboveGround = createGroundGuard(camera, controls.target, [terrain, surroundings]);
const water = createWater();
scene.add(water.group);

const veg = createVegetation(scene);
console.log('vegetation counts:', veg.counts);

const clouds = createClouds(scene);
const precipitation = createPrecipitation(scene, camera);
const birds = createBirds(scene);
const dinosaurs = createDinosaurs(scene);

/* ---------- Shadows ---------- */
scene.traverse((obj) => {
  if (!obj.isMesh) return;
  const materials = [].concat(obj.material);
  const lit = materials.some((m) =>
    m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial);
  if (!lit) return;
  obj.receiveShadow = true;
  obj.castShadow = materials.every((m) => !m.transparent);
});

/* ---------- Sky reflections on the water ---------- */
const envScene = new THREE.Scene();
const updateEnvSky = createSky(envScene);
const envCamera = new THREE.PerspectiveCamera();
const pmrem = new THREE.PMREMGenerator(renderer);
let envTarget = null;
let envAge = Infinity;

function updateReflections(dt) {
  envAge += dt;
  if (envAge < quality.reflections) return;
  envAge = 0;
  updateEnvSky(state.hour, sunPosition, envCamera);
  const next = pmrem.fromScene(envScene, 0, 0.1, 1200);
  for (const mesh of [water.river, water.swamp]) {
    const first = !mesh.material.envMap;
    mesh.material.envMap = next.texture;
    if (first) mesh.material.needsUpdate = true;
  }
  envTarget?.dispose();
  envTarget = next;
}

/* ---------- Post-processing: anti-aliasing, bloom, tone mapping ---------- */
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, {
  type: THREE.HalfFloatType, samples: 4,
}));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.35, // strength
  0.5,  // radius
  1.05, // threshold: only very bright things glow
);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resizeComposer() {
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(window.innerWidth, window.innerHeight);
}
resizeComposer();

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

// restore the saved world, before anything below reads the time of day
persistWorld(camera, controls);

/* ---------- Sound ---------- */
const audio = createAudio(camera);
const soundButton = el('soundToggle');
const volumeSlider = el('volume');

const showSound = () => {
  if (soundButton) soundButton.textContent = audio.enabled ? 'Sound: on' : 'Sound: off';
};

soundButton?.addEventListener('click', () => {
  // if the browser is still holding the sound back, this click starts it
  audio.setEnabled(!(audio.enabled && audio.running));
  showSound();
});

// On by default. Browsers may block audio until the first click or key press.
audio.setEnabled(true);
showSound();

const unlockEvents = ['pointerup', 'keydown'];
function unlock(event) {
  if (event.target === soundButton) return; // the button handles itself
  unlockEvents.forEach((type) => window.removeEventListener(type, unlock, true));
  if (audio.enabled) audio.setEnabled(true);
}
unlockEvents.forEach((type) => window.addEventListener(type, unlock, true));

volumeSlider?.addEventListener('input', (e) => audio.setVolume(parseFloat(e.target.value)));

/* ---------- Quality modes ---------- */
const QUALITY = {
  // pixelRatio: upper limit; shadows and reflections: seconds between redraws
  ultra: { pixelRatio: 2, shadows: 0, reflections: 0.5, shadowSize: 4096, bloom: true },
  super: { pixelRatio: 1.5, shadows: 0.2, reflections: 2, shadowSize: 4096, bloom: true },
  premium: { pixelRatio: 1, shadows: 0.5, reflections: 5, shadowSize: 2048, bloom: false }, // lightest
};
let quality = QUALITY.super;
let shadowAge = 0;

function setQuality(name) {
  if (!QUALITY[name]) name = 'super';
  quality = QUALITY[name];

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  resizeComposer();

  bloom.enabled = quality.bloom;
  const shadow = lights.dir.shadow;
  if (shadow.mapSize.x !== quality.shadowSize) {
    shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
    shadow.map?.dispose();
    shadow.map = null; // rebuilt at the new size on the next shadow redraw
  }

  renderer.shadowMap.autoUpdate = quality.shadows === 0;
  renderer.shadowMap.needsUpdate = true;

  // used by clouds.js and water.js once they support the two modes
  clouds.setQuality?.(name);
  water.setQuality?.(name);

  try { localStorage.setItem('quality', name); } catch { /* storage unavailable */ }
  const menu = el('quality');
  if (menu) menu.value = name;
}

function updateShadows(dt) {
  if (quality.shadows === 0) return; // redrawn every frame automatically
  shadowAge += dt;
  if (shadowAge < quality.shadows) return;
  shadowAge = 0;
  renderer.shadowMap.needsUpdate = true;
}

el('quality')?.addEventListener('change', (e) => setQuality(e.target.value));

let savedQuality = null;
try { savedQuality = localStorage.getItem('quality'); } catch { /* storage unavailable */ }
setQuality(savedQuality ?? 'super');

const clock = new THREE.Clock();

// Gentle daily camera swing around the view target, initialised from the
// starting hour so it never jumps on first frame.
let lastSwing = Math.sin((state.hour / 24) * Math.PI * 2) * 0.2;

// One failing part is reported once and no longer freezes the whole simulation
const reported = new Set();
function safely(name, run) {
  try {
    run();
  } catch (error) {
    if (!reported.has(name)) console.error(`${name} failed on day ${state.day} (${state.season})`, error);
    reported.add(name);
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);
  update(dt);

  // Camera swing: rotate the camera position around the target once per day.
  // Done first, so the sky and weather use this frame's camera position.
  const swing = Math.sin((state.hour / 24) * Math.PI * 2) * 0.2;
  camera.position.sub(controls.target)
    .applyAxisAngle(camera.up, swing - lastSwing)
    .add(controls.target);
  lastSwing = swing;
  controls.update();
  keepAboveGround();

  // lights and sky before clouds, which read the sun direction and lightning
  updateLights(state.hour, camera, lights, state.cloudCover, dt);
  updateSky(state.hour, sunPosition, camera);
  audio.update(dt); // after the lights, so thunder follows each flash

  safely('water', () => water.update(dt));
  terrain.userData.whiteUniform.value =
    THREE.MathUtils.smoothstep(state.snowDepth, 0, 1.2);
  surroundings.userData.whiteUniform.value = terrain.userData.whiteUniform.value;
  safely('veg', () => veg.update(dt));
  safely('clouds', () => clouds.update(dt));
  safely('precipitation', () => precipitation.update(dt));
  safely('birds', () => birds.update(dt));
  safely('dinosaurs', () => dinosaurs.update(dt));
  updateUI();

  updateReflections(dt);
  updateShadows(dt);
  composer.render();
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  resizeComposer();
});