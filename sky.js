import * as THREE from 'three';

const { smoothstep } = THREE.MathUtils;
const C = (hex) => new THREE.Color(hex);
const TOP = { day: C('#3f7fd0'), dusk: C('#3b4a80'), night: C('#050b1c') };
const LOW = { day: C('#b9d8f2'), dusk: C('#ff9a5c'), night: C('#141f3d') };

export function createSky(scene) {
  const geo = new THREE.SphereGeometry(950, 32, 32);
  const colors = new Float32Array(geo.attributes.position.count * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const dome = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.BackSide, fog: false,
    toneMapped: false, depthTest: false, depthWrite: false,
  }));
  dome.renderOrder = -10;

  const sun = new THREE.Mesh(new THREE.SphereGeometry(22, 32, 32),
    new THREE.MeshBasicMaterial({ color: '#fff3c4', fog: false, toneMapped: false }));

  scene.add(dome, sun);
  scene.fog = new THREE.Fog('#b9d8f2', 250, 600);

  const top = new THREE.Color();
  const low = new THREE.Color();
  const c = new THREE.Color();

  return function updateSky(sunDir, camera, lights) {
    const night = 1 - smoothstep(sunDir.y, -0.2, 0.02);
    const dusk = 1 - smoothstep(Math.abs(sunDir.y), 0, 0.25);
    top.copy(TOP.day).lerp(TOP.night, night).lerp(TOP.dusk, dusk * 0.7);
    low.copy(LOW.day).lerp(LOW.night, night).lerp(LOW.dusk, dusk * 0.8);

    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      c.copy(low).lerp(top, smoothstep(pos.getY(i) / 950, 0, 0.5));
      c.toArray(colors, i * 3);
    }
    geo.attributes.color.needsUpdate = true;
    scene.fog.color.copy(low);

    dome.position.copy(camera.position);
    sun.position.copy(sunDir).multiplyScalar(850).add(camera.position);
    sun.visible = sunDir.y > -0.05;

    // push moon and stars out beyond the larger land
    const { disc } = lights.moon.userData;
    disc.position.sub(camera.position).multiplyScalar(2.4).add(camera.position);
    disc.scale.setScalar(2.4);
    lights.stars.scale.setScalar(2.4);
    lights.skyDome.visible = false;
  };
}