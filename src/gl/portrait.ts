import * as THREE from 'three';
import { REVEAL_GLSL, type SharedUniforms } from './shared';

/** The photograph, as a relief that gives way wherever the mask is high. */
export function createPortrait(geometry: THREE.BufferGeometry, map: THREE.Texture, shared: SharedUniforms): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uMask: shared.uMask,
      uRes: shared.uRes,
      uFlood: shared.uFlood,
      uFloodOrigin: shared.uFloodOrigin,
      uInvert: shared.uInvert,
      uDeep: shared.uDeep,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec2 vLocal;
      void main() {
        vUv = uv;
        vLocal = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform sampler2D uMask;
      uniform vec2 uRes;
      uniform vec3 uDeep;
      varying vec2 vUv;
      varying vec2 vLocal;
      ${REVEAL_GLSL}
      void main() {
        vec4 c = texture2D(uMap, vUv); // premultiplied
        float m = revealAt(texture2D(uMask, gl_FragCoord.xy / uRes).r, vLocal);
        float hide = smoothstep(0.42, 0.74, m);
        // a thin line of the deep colour where the skin is giving way
        float rim = smoothstep(0.30, 0.46, m) * (1.0 - smoothstep(0.46, 0.74, m));
        vec3 rgb = c.rgb * (1.0 - hide) + (uDeep * 1.3) * rim * 0.5 * c.a * (1.0 - hide);
        gl_FragColor = vec4(rgb, c.a * (1.0 - hide));
      }`,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    depthTest: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return mesh;
}
