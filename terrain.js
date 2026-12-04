import * as THREE from 'three';

// A flat valley: hills on either side of a carved river groove.
export function createTerrain() {
  const size = 200;
  const res = 128;
  const geo = new THREE.PlaneGeometry(size, size, res, res);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const x = v.x / size;
    const z = v.z / size;

    let h = 0;
    h += 5 * Math.sin(x * 3) * Math.cos(z * 2);
    h += 3 * Math.sin(x * 6 + z * 4);
    h += 1.5 * Math.sin(x * 18) * Math.cos(z * 11);

    // Carve a river valley groove running across the valley at z = 0.
    h -= 7 * Math.exp(-(z * z) / 0.12);

    v.y = h;
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0x5a854a });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
