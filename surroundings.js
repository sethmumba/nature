import * as THREE from 'three';
import { riverX } from './terrain.js';
import { applyWhite } from './whiten.js';

const BINS = 240;                    // detail along each side
const RINGS = [1, 1.04, 1.12, 1.25, 1.45, 1.75, 2.3, 3.2, 4.5]; // outward steps

// Land that continues outward from the edge of the terrain, hiding the void
export function createSurroundings(terrain) {
  terrain.updateMatrixWorld(true);

  // the terrain itself is taken to be the mesh with the most vertices
  let source = null;
  terrain.traverse((o) => {
    if (o.isMesh && (!source || o.geometry.attributes.position.count
      > source.geometry.attributes.position.count)) source = o;
  });

  const position = source.geometry.attributes.position;
  const colors = source.geometry.attributes.color;
  const box = new THREE.Box3().setFromBufferAttribute(position).applyMatrix4(source.matrixWorld);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const base = [].concat(source.material)[0].color;

  // For each side keep, per slice, the vertex closest to that edge
  const sides = [0, 1, 2, 3].map(() => new Array(BINS + 1));
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).applyMatrix4(source.matrixWorld);
    const u = (v.x - box.min.x) / size.x;
    const w = (v.z - box.min.z) / size.z;
    // distance to each side, and position along it (going once around)
    [[w, u], [1 - u, w], [1 - w, 1 - u], [u, 1 - w]].forEach(([gap, along], s) => {
      if (gap > 0.03) return;
      const bin = Math.round(along * BINS);
      const best = sides[s][bin];
      if (best && best.gap <= gap) return;
      const color = colors
        ? new THREE.Color().fromBufferAttribute(colors, i).multiply(base)
        : base.clone();
      sides[s][bin] = { gap, point: v.clone(), color };
    });
  }
  const edge = sides.flatMap((side) => side.filter(Boolean));
  const level = edge.reduce((sum, e) => sum + e.point.y, 0) / edge.length;

  const positions = [];
  const vertexColors = [];
  const indices = [];
  RINGS.forEach((scale, r) => {
    const away = r / (RINGS.length - 1);
    edge.forEach(({ point, color }) => {
      const x = center.x + (point.x - center.x) * scale;
      const z = center.z + (point.z - center.z) * scale;
      const hills = (Math.sin(x * 0.021) * Math.cos(z * 0.017) + Math.sin((x + z) * 0.008))
        * 7 * Math.min(away * 3, 1);
      let y = THREE.MathUtils.lerp(point.y, level, Math.min(away * 2, 1)) + hills;
      // leave a channel where the river carries on
      if (r > 0 && Math.abs(z) <= 300 && Math.abs(x - riverX(z)) < 16) y = Math.min(y, -4);
      positions.push(x, y, z);
      const shade = 1 + Math.sin(x * 0.047 + z * 0.031) * 0.06;
      vertexColors.push(color.r * shade, color.g * shade, color.b * shade);
    });
  });

  const n = edge.length;
  for (let r = 0; r < RINGS.length - 1; r++) {
    for (let i = 0; i < n; i++) {
      const a = r * n + i;
      const b = r * n + ((i + 1) % n);
      indices.push(a, b, a + n, b, b + n, a + n);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(vertexColors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, side: THREE.DoubleSide,
  }));
  applyWhite(mesh, { slope: true });
  mesh.receiveShadow = true;
  return mesh;
}

// Keeps the camera above the land. Returns a function to call after controls.update().
export function createGroundGuard(camera, target, lands, clearance = 8) {
  const CELL = 6;
  const heights = new Map(); // highest ground in each cell
  const key = (i, j) => `${i},${j}`;
  const v = new THREE.Vector3();

  for (const land of lands) {
    land.updateMatrixWorld(true);
    land.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh) return;
      const position = o.geometry.attributes.position;
      const index = o.geometry.index;
      const count = index ? index.count : position.count;
      const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      for (let t = 0; t < count; t += 3) {
        corners.forEach((c, k) => c.fromBufferAttribute(position, index ? index.getX(t + k) : t + k)
          .applyMatrix4(o.matrixWorld));
        const [a, b, c] = corners;
        // sample across the whole triangle, so large triangles leave no holes
        const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
        const steps = Math.min(Math.ceil(longest / CELL) + 1, 60);
        for (let p = 0; p <= steps; p++) {
          for (let q = 0; q <= steps - p; q++) {
            v.copy(a).addScaledVector(a.clone().negate().add(b), p / steps)
              .addScaledVector(c.clone().sub(a), q / steps);
            const id = key(Math.floor(v.x / CELL), Math.floor(v.z / CELL));
            if (!(heights.get(id) >= v.y)) heights.set(id, v.y);
          }
        }
      }
    });
  }

  // blends between neighbouring cells, so the camera glides instead of stepping
  function groundAt(x, z) {
    const gx = x / CELL - 0.5, gz = z / CELL - 0.5;
    const i = Math.floor(gx), j = Math.floor(gz);
    const tx = gx - i, tz = gz - j;
    const h = (a, b) => heights.get(key(a, b)) ?? 0;
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(h(i, j), h(i + 1, j), tx),
      THREE.MathUtils.lerp(h(i, j + 1), h(i + 1, j + 1), tx),
      tz,
    );
  }

  return function keepAboveGround() {
    const floor = groundAt(camera.position.x, camera.position.z) + clearance;
    if (camera.position.y < floor) {
      camera.position.y = floor;
      camera.lookAt(target);
    }
  };
}