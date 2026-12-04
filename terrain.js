import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';

const noise = new ImprovedNoise();
const { smoothstep } = THREE.MathUtils;

// Winding centreline of the river as it runs away from the camera.
// Shared by terrain.js and water.js so the water follows the same path.
export function riverX(z) {
  return 14 * Math.sin(z * 0.05) + 7 * Math.sin(z * 0.13 + 2);
}

function height(x, z) {
  const d = Math.abs(x - riverX(z));
  const hills = smoothstep(d, 6, 90) * 20;
  const rough =
    noise.noise(x * 0.025, z * 0.025, 0.5) * 8 +
    noise.noise(x * 0.07, z * 0.07, 3.5) * 2;
  const bed = (1 - smoothstep(d, 5, 9)) * 3;
  return hills + rough * smoothstep(d, 7, 35) - bed;
}

export function createTerrain() {
  const size = 220;
  const res = 256;
  const geo = new THREE.PlaneGeometry(size, size, res, res);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const { x, z } = v;

    const h = height(x, z);
    v.y = h;
    pos.setXYZ(i, v.x, h, v.z);

    // Colours by height: brown below -2, blend to green by 1,
    // blend green to grey-brown between 14 and 26. Slightly brighter green.
    if (h < -2) {
      c.setHex(0x5a4433);
    } else if (h < 1) {
      const t = smoothstep(-2, 1, h);
      c.setHex(0x5a4433).lerp(c.setHex(0x6aa84f), t);
    } else if (h > 24) {
      const t = smoothstep(24, 30, h);
      c.setHex(0x6aa84f).lerp(c.setHex(0x7a7266), t);
    } else {
      c.setHex(0x6aa84f);
    }

    // Slight noise variation so colour edges aren't perfectly flat.
    const n = noise.noise(x * 0.08, z * 0.08, 0) * 0.05;
    c.offsetHSL(0, n * 0.5, n);
    c.toArray(colors, i * 3);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
