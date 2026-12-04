import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { sunPosition, createLights } from './lights.js';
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
const { hemi, dir } = createLights();
scene.add(hemi, dir);

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
