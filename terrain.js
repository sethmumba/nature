import * as THREE from 'three';

// 220x220 valley, 256 segments, with a winding river channel running
// away from the camera (toward -z) and hills on both sides.
export function createTerrain() {
  const size = 220;
  const res = 256;
  const half = size / 2;
  const geo = new THREE.PlaneGeometry(size, size, res, res);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const c = new THREE.Color();

  // Winding centreline of the river as it runs away from the camera.
  function riverCenterX(z) {
    return 14 * Math.sin(z * 0.05) + 7 * Math.sin(z * 0.13 + 2);
  }

  const channelHalfWidth = 5;
  const channelDepth = 3;
  const hillHeight = 20;

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    let { x, z } = v;

    const cx = riverCenterX(z);
    const d = Math.abs(x - cx);

    let h;
    if (d <= channelHalfWidth) {
      // Flat river channel floor.
      h = -channelDepth;
    } else {
      // Hill rising away from the channel, capped at hillHeight.
      const t = Math.min((d - channelHalfWidth) / 40, 1);
      h = hillHeight * t * t;
      // Smaller bumps on the slopes.
      h += 3 * Math.sin(x * 0.6) * Math.cos(z * 0.5);
      h += 2 * Math.sin(x * 1.4 + z * 0.9 + 1);
      h = Math.min(h, hillHeight + 2);
    }

    v.y = h;
    pos.setXYZ(i, v.x, h, v.z);

    // Vertex colours: brown channel, green slopes, grey-brown peaks.
    if (h <= -2.5) {
      c.setHex(0x5a4433);
    } else if (h > 15) {
      c.setHex(0x7a7266);
    } else {
      const t = (h + 2.5) / 17.5;
      c.setHex(0x3d5a2d).lerp(c.setHex(0x7a9a55), t);
    }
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
