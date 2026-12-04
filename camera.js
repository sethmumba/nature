import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export function createCamera(domElement) {
  const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / window.innerHeight,
    0.1,
    3000
  );
  // Positioned so a level look shows the sky and sun, while still covering the valley.
  camera.position.set(0, 45, 130);
  camera.lookAt(0, 14, -15);

  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.target.set(0, 6, -15);
  controls.minDistance = 60;
  controls.maxDistance = 500;

  return { camera, controls };
}
