import * as THREE from 'three';
const { smoothstep } = THREE.MathUtils;import { riverX } from './terrain.js';
import { state } from './state.js';
import { applyWhite } from './whiten.js';

function createNormalMap() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const k = (Math.PI * 2) / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.sin(k * (3 * x + 2 * y)) * 0.15 + Math.sin(k * (7 * x - 5 * y)) * 0.08;
      const dy = Math.sin(k * (2 * x - 4 * y)) * 0.15 + Math.sin(k * (5 * x + 8 * y)) * 0.08;
      img.data.set([128 + dx * 127, 128 + dy * 127, 250, 255], (y * size + x) * 4);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 65);
  return tex;
}

function buildRibbon() {
  const positions = [];
  const uvs = [];
  const indices = [];
  let v = 0;

  for (let z = 300; z >= -300; z -= 1) {
    const cx = riverX(z);
    const along = (300 - z) / 600;
    positions.push(cx - 12, 0, z, cx + 12, 0, z);
    uvs.push(0, along, 1, along);
    if (v > 0) indices.push(v - 2, v - 1, v, v - 1, v + 1, v);
    v += 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createWater() {
  const normalMap = createNormalMap();
  const riverMat = new THREE.MeshStandardMaterial({
    color: 0x4a8ea8, transparent: true, opacity: 0.82, roughness: 0.2, normalMap,
  });
  const swampMat = new THREE.MeshStandardMaterial({
    color: 0x55703f, transparent: true, opacity: 0.9, roughness: 0.3,
  });

  const river = new THREE.Mesh(buildRibbon(), riverMat);
  const swampGeo = new THREE.CircleGeometry(20, 80);
  swampGeo.rotateX(-Math.PI / 2);
  const swamp = new THREE.Mesh(swampGeo, swampMat);
  swamp.position.set(34, 0, -40);

  // Pale the water and stop the flow as ice builds; thaw reverses it.
  applyWhite(river, { slope: false });
  applyWhite(swamp, { slope: false });

  const group = new THREE.Group();
  group.add(river, swamp);

  return {
    group,
    river,
    swamp,
    update(dt) {
      const level = Number.isFinite(state.riverLevel) ? state.riverLevel : 0.5;
      group.position.y = -2.4 + level;
      // Ice thickens => water paler and slower; thaw reverses.
      const ice = smoothstep(state.ice, 0, 0.6);
      river.userData.whiteUniform.value = ice * 0.7;
      swamp.userData.whiteUniform.value = ice * 0.7;
      normalMap.offset.y += (0.12 + state.wind.speed * 0.018) * (1 - ice * 0.9) * dt;
      riverMat.normalScale.setScalar((0.5 + state.wind.speed * 0.04) * (1 - ice * 0.9));
    },
  };
}