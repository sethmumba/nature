import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const MIN_HEIGHT = 4; // lowest the camera may go, in world units

export function createCamera(domElement) {
  // near = 0.5 gives much better depth precision than 0.1 (less flickering)
  const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / window.innerHeight,
    0.5,
    3000
  );
  // Positioned so a level look shows the sky and sun, while still covering the valley.
  camera.position.set(0, 45, 130);

  const controls = new OrbitControls(camera, domElement);
  controls.target.set(0, 6, -15);

  // smooth, weighted movement
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.rotateSpeed = 0.6;
  controls.zoomSpeed = 0.8;
  controls.panSpeed = 0.7;
  controls.zoomToCursor = true;
  controls.screenSpacePanning = false; // panning slides along the ground

  controls.minDistance = 60;
  controls.maxDistance = 500;
  controls.minPolarAngle = 0.15;
  controls.maxPolarAngle = Math.PI * 0.54; // slightly below level, to look up at the sky

  const offset = new THREE.Vector3();
  const baseUpdate = controls.update.bind(controls);
  controls.update = (dt) => {
    const changed = baseUpdate(dt);
    // keep the view over the valley
    const t = controls.target;
    offset.copy(t);
    t.x = THREE.MathUtils.clamp(t.x, -150, 150);
    t.y = THREE.MathUtils.clamp(t.y, 0, 40);
    t.z = THREE.MathUtils.clamp(t.z, -220, 180);
    camera.position.add(offset.subVectors(t, offset));
    // never dip into the ground or water
    if (camera.position.y < MIN_HEIGHT) {
      camera.position.y = MIN_HEIGHT;
      camera.lookAt(t);
    }
    return changed;
  };
  controls.update();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  return { camera, controls };
}