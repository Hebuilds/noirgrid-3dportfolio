import * as THREE from 'three';
import type { SharedUniforms } from './shared';

// The shadow image is the silhouette with this much empty margin added on each
// side before blurring (see tools/prep-portrait.mjs: PAD / SW and PAD / SH).
const PAD_X = 0.125;
const PAD_Y = 64 / 405;

export interface Shadow {
  mesh: THREE.Mesh;
  strength: THREE.IUniform<number>;
}

/**
 * A soft shadow of the figure on the ground behind it. On a light page this is
 * what lifts the white jacket off the background.
 */
export function createShadow(map: THREE.Texture, aspect: number, shared: SharedUniforms): Shadow {
  const strength = { value: 0.3 };
  const geometry = new THREE.PlaneGeometry(2 * aspect * (1 + 2 * PAD_X), 2 * (1 + 2 * PAD_Y));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uShadow: { value: map },
      uInk: shared.uInk,
      uStrength: strength,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uShadow;
      uniform vec3 uInk;
      uniform float uStrength;
      varying vec2 vUv;
      void main() {
        float a = texture2D(uShadow, vUv).r * uStrength;
        gl_FragColor = vec4(uInk * a, a);
      }`,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    depthTest: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  // behind the head, and thrown a little down and to the right (light is upper left)
  mesh.position.set(0.045, -0.035, -0.14);
  mesh.renderOrder = 0;
  mesh.frustumCulled = false;
  return { mesh, strength };
}
