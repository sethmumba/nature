import * as THREE from 'three';

// Shared shader helper for whitening by snow depth.
//
// Applies a `uSnow` uniform (0 = none, 1 = fully white) that tints the
// fragment's diffuse colour toward white. Used by terrain, vegetation and
// water so every surface whitens with the same helper.
//
// Options:
//   slope: when true, a per-vertex `vSnow` varying scales the whitening by
//          surface flatness (flat ground holds more snow than steep slopes).
//   tint:  an optional hex/color applied as a uniform `uTint` multiplier in
//          the fragment shader (seasonal grass/leaf colour).
//
// Any existing `onBeforeCompile` hook is chained, so this composes with the
// sway shader (trees/grass) and other helpers.
export function applyWhite(mesh, { slope = false, tint = null } = {}) {
  const prev = mesh.onBeforeCompile;

  const vertexInject = slope ? `varying float vSnow;\n` : '';
  const vertexSnow = slope
    ? `float slope = length(normalize(normalMatrix * normal).xz);\nvSnow = 1.0 - clamp(slope, 0.0, 1.0);\n`
    : '';
  const tintFrag = tint ? `diffuseColor.rgb *= uTint;\n` : '';
  const fragmentDecl = slope ? `varying float vSnow;\n` : '';
  const fragmentSnow = slope
    ? `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), uSnow * vSnow);\n`
    : `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), uSnow);\n`;

  mesh.onBeforeCompile = (shader) => {
    if (prev) prev(shader);

    shader.uniforms.uSnow = { value: 0 };
    mesh.userData.whiteUniform = shader.uniforms.uSnow;

    if (tint) {
      const t = new THREE.Color(tint);
      shader.uniforms.uTint = { value: t };
      mesh.userData.tintUniform = shader.uniforms.uTint;
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        'void main()',
        `uniform float uSnow;\n${vertexInject}void main()`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>${vertexSnow}`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main()',
        `uniform float uSnow;\n${fragmentDecl}void main()`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>${tintFrag}${fragmentSnow}`
      );
  };
}
