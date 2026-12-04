import * as THREE from 'three';

// Shared sun direction: fixed morning sun, about 25 degrees up.
// Used by both the Sky addon sunPosition and the DirectionalLight so they match.
export const sunPosition = new THREE.Vector3(-50, 23, 0);

export function createLights() {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 0.3);
  hemi.position.set(0, 50, 0);

  // DirectionalLight from the morning sun, matched to the Sky sunPosition.
  const dir = new THREE.DirectionalLight(0xffffff, 0.9);
  dir.position.copy(sunPosition);
  dir.target.set(0, 0, 0);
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
