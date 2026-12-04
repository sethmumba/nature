import * as THREE from 'three';

export function createLights() {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 0.4);
  hemi.position.set(0, 50, 0);

  // DirectionalLight from the side at a low-ish angle (~35 degrees) so
  // slopes pick up shading. Weaker hemisphere than the sun.
  const dir = new THREE.DirectionalLight(0xffffff, 1);
  dir.position.set(80, 55, 25);
  dir.castShadow = true;
  dir.shadow.mapSize.width = 1024;
  dir.shadow.mapSize.height = 1024;
  dir.shadow.camera.near = 0.5;
  dir.shadow.camera.far = 350;
  dir.shadow.camera.left = -140;
  dir.shadow.camera.right = 140;
  dir.shadow.camera.top = 140;
  dir.shadow.camera.bottom = -140;

  return { hemi, dir };
}
