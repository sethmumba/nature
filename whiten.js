import * as THREE from 'three';

const NOISE = /* glsl */ `
float snowHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float snowNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(snowHash(i), snowHash(i + vec3(1, 0, 0)), f.x),
                 mix(snowHash(i + vec3(0, 1, 0)), snowHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(snowHash(i + vec3(0, 0, 1)), snowHash(i + vec3(1, 0, 1)), f.x),
                 mix(snowHash(i + vec3(0, 1, 1)), snowHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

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

        shader.vertexShader = 'varying vec3 vSnowPos;\nvarying float vSnowUp;\n' +
          shader.vertexShader.replace(
            '#include <project_vertex>',
            `#include <project_vertex>
            vec4 snowPos = vec4(transformed, 1.0);
            vec3 snowNormal = normal;
            #ifdef USE_INSTANCING
              snowPos = instanceMatrix * snowPos;
              snowNormal = mat3(instanceMatrix) * snowNormal;
            #endif
            vSnowPos = (modelMatrix * snowPos).xyz;
            vSnowUp = normalize(mat3(modelMatrix) * snowNormal + vec3(0.0, 0.00001, 0.0)).y;`
          );

        shader.fragmentShader =
          'uniform float uSnow;\nuniform vec3 uTint;\nvarying vec3 vSnowPos;\nvarying float vSnowUp;\n' +
          NOISE +
          shader.fragmentShader
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>
              diffuseColor.rgb *= uTint;
              float snowFine = snowNoise(vSnowPos * 7.0);
              float snowPatch = snowNoise(vSnowPos * 0.35) * 0.55
                + snowNoise(vSnowPos * 1.7) * 0.3 + snowFine * 0.15;
              float snowAmount = uSnow ${slope ? '* smoothstep(0.55, 0.95, vSnowUp)' : ''};
              // snow gathers in patches first, then closes over
              float snowCover = smoothstep(snowPatch - 0.15, snowPatch + 0.15, snowAmount * 1.3 - 0.15);
              vec3 snowColor = mix(vec3(0.76, 0.82, 0.92), vec3(0.94, 0.95, 0.97), snowPatch)
                * (0.95 + 0.08 * snowFine);
              diffuseColor.rgb = mix(diffuseColor.rgb, snowColor, snowCover);`
            )
            .replace(
              '#include <roughnessmap_fragment>',
              `#include <roughnessmap_fragment>
              // scattered ice crystals catch the light
              float snowGlint = step(0.985, snowHash(floor(vSnowPos * 28.0)));
              roughnessFactor = mix(roughnessFactor, mix(0.8, 0.18, snowGlint), snowCover);`
            );
      };
      material.customProgramCacheKey = () => `${prevKey}|white2|${slope}`;
      material.needsUpdate = true;
    }

    mesh.userData.whiteUniform = material.userData.white.uSnow;
    mesh.userData.tintUniform = material.userData.white.uTint;
  }
}