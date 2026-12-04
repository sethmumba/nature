import * as THREE from 'three';

export function createLights() {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 0.6);
  hemi.position.set(0, 50, 0);

  const dir = new THREE.DirectionalLight(0xffffff, 1);
  dir.position.set(50, 80, 40);
  dir.castShadow = true;
  dir.shadow.mapSize.width = 1024;
  dir.shadow.mapSize.height = 1024;
  dir.shadow.camera.near = 0.5;
  dir.shadow.camera.far = 250;
  dir.shadow.camera.left = -70;
  dir.shadow.camera.right = 70;
  dir.shadow.camera.top = 70;
  dir.shadow.camera.bottom = -70;

  return { hemi, dir };
}
