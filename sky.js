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
  scene.fog = new THREE.Fog('#b9d8f2', 200, 500);

  const top = new THREE.Color();
  const low = new THREE.Color();
  const c = new THREE.Color();

  return function updateSky(hour, sunDir, camera) {
    const y = Math.sin(((hour - 6) / 24) * Math.PI * 2);
    const night = 1 - smoothstep(y, -0.2, 0.02);
    const dusk = 1 - smoothstep(Math.abs(y), 0, 0.35);
    top.copy(TOP.day).lerp(TOP.night, night).lerp(TOP.dusk, dusk * 0.7);
    low.copy(LOW.day).lerp(LOW.night, night).lerp(LOW.dusk, dusk * 0.8);

    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      c.copy(low).lerp(top, smoothstep(pos.getY(i) / 950, 0, 0.45));
      c.toArray(colors, i * 3);
    }
    geo.attributes.color.needsUpdate = true;
    scene.fog.color.copy(low);

    dome.position.copy(camera.position);
    sun.position.copy(sunDir).multiplyScalar(850).add(camera.position);
    sun.visible = y > -0.05;
  };
}