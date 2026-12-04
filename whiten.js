import * as THREE from 'three';

// Shared snow whitening and optional tint for any mesh.
// uSnow: 0 = none, 1 = white. slope: only flatter faces hold snow.
export function applyWhite(mesh, { slope = false, tint = null } = {}) {
  for (const material of [].concat(mesh.material)) {
    // A material shared by several meshes is patched only once
    if (!material.userData.white) {
      const uniforms = {
        uSnow: { value: 0 },
        uTint: { value: new THREE.Color(tint ?? 0xffffff) },
      };
      material.userData.white = uniforms;

      const prev = material.onBeforeCompile;
      const prevKey = prev.toString();

      material.onBeforeCompile = (shader, renderer) => {
        prev.call(material, shader, renderer);
        Object.assign(shader.uniforms, uniforms);

        shader.vertexShader = 'varying float vSnow;\n' + shader.vertexShader.replace(
          /void main\(\)\s*\{/,
          `void main() {
            vSnow = ${slope ? 'smoothstep(normal.y, 0.55, 0.95)' : '1.0'};`
        );

        shader.fragmentShader =
          'uniform float uSnow;\nuniform vec3 uTint;\nvarying float vSnow;\n' +
          shader.fragmentShader.replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            diffuseColor.rgb *= uTint;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92), uSnow * vSnow);`
          );
      };
      material.customProgramCacheKey = () => `${prevKey}|white|${slope}`;
      material.needsUpdate = true;
    }

    mesh.userData.whiteUniform = material.userData.white.uSnow;
    mesh.userData.tintUniform = material.userData.white.uTint;
  }
}