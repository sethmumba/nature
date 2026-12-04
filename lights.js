import * as THREE from 'three';

// Fixed morning sun, about 25 degrees up.
// Used by both the Sky addon and the DirectionalLight so they match.
export const sunPosition = new THREE.Vector3(-50, 23, 0);

export function createLights() {
  const hemi = new THREE.HemisphereLight(0xcfe2ff, 0x6b5a40, 2.0);
  hemi.position.set(0, 50, 0);

  const dir = new THREE.DirectionalLight(0xfff1dc, 4.5);
  dir.position.copy(sunPosition).setLength(180);
  dir.target.position.set(0, 0, 0);
  dir.castShadow = true;
  dir.shadow.mapSize.set(2048, 2048);
  dir.shadow.camera.near = 0.5;
  dir.shadow.camera.far = 400;
  dir.shadow.camera.left = -160;
  dir.shadow.camera.right = 160;
  dir.shadow.camera.top = 160;
  dir.shadow.camera.bottom = -160;
  dir.shadow.normalBias = 0.8;

  return { hemi, dir };
}