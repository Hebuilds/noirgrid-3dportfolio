import * as THREE from 'three';
import { REVEAL_GLSL, type SharedUniforms } from './shared';

export interface Core {
  group: THREE.Group;
  /** 0 = only seen through gaps between panels … 1 = the lit centrepiece */
  glow: THREE.IUniform<number>;
}

/**
 * The dark solid under the panels: the relief, near-black, drawn with pale
 * contour lines of its own depth. A mirrored, flattened copy closes the back so
 * it can turn once the panels have left it.
 */
export function createCore(geometry: THREE.BufferGeometry, map: THREE.Texture, shared: SharedUniforms): Core {
  const glow = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uGlow: glow,
      uMask: shared.uMask,
      uRes: shared.uRes,
      uFlood: shared.uFlood,
      uFloodOrigin: shared.uFloodOrigin,
      uInvert: shared.uInvert,
      uTime: shared.uTime,
      uAccent: shared.uAccent,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocal;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vLocal = position;
        vec4 mv = modelViewMatrix * vec4(position - vec3(0.0, 0.0, 0.014), 1.0);
        vView = mv.xyz;
        vN = normalMatrix * normal;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform sampler2D uMask;
      uniform vec2 uRes;
      uniform float uGlow;
      uniform float uTime;
      uniform vec3 uAccent;
      varying vec2 vUv;
      varying vec3 vLocal;
      varying vec3 vN;
      varying vec3 vView;
      ${REVEAL_GLSL}
      void main() {
        float a = texture2D(uMap, vUv).a;
        if (a < 0.96) discard; // only under fully opaque photograph, or it shows as a dark fringe through the soft edge
        float m = revealAt(texture2D(uMask, gl_FragCoord.xy / uRes).r, vLocal.xy);
        // At rest the solid is not drawn at all: on a light ground it would show
        // as a dark fringe through the photograph's soft edge.
        if (max(m, uGlow) < 0.03) discard;
        float lit = max(smoothstep(0.3, 0.7, m), uGlow);
        vec3 N = normalize(vN);
        vec3 V = normalize(-vView);
        if (!gl_FrontFacing) N = -N;

        // contour lines of depth, slowly climbing
        float z = vLocal.z * 34.0 - uTime * 0.12;
        float f = fract(z);
        float w = fwidth(z);
        float line = 1.0 - smoothstep(w * 0.6, w * 1.8, min(f, 1.0 - f));
        line *= smoothstep(0.0015, 0.012, w); // no line across flat spots (the tip of the nose), where one would flood
        float fres = pow(1.0 - max(dot(N, V), 0.0), 2.2);

        // a survey line that sweeps down the figure
        float sweepY = 1.15 - mod(uTime * 0.28, 3.2);
        float dy = vLocal.y - sweepY;
        float wash = smoothstep(0.22, 0.0, dy) * step(0.0, dy);
        float mark = smoothstep(0.007, 0.0, abs(dy));

        vec3 col = vec3(0.030, 0.038, 0.035) + vec3(0.02, 0.028, 0.025) * uGlow;
        col += vec3(0.93, 0.95, 0.92) * (line * mix(0.24, 0.5, uGlow) * (1.0 + wash * 0.9 * uGlow) + fres * mix(0.10, 0.42, uGlow)) * lit;
        col += uAccent * mark * uGlow * 0.9;
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.DoubleSide,
    depthWrite: true,
    depthTest: true,
  });

  const front = new THREE.Mesh(geometry, material);
  const back = new THREE.Mesh(geometry, material);
  back.scale.z = -0.55;
  for (const m of [front, back]) {
    m.renderOrder = 1;
    m.frustumCulled = false;
  }
  const group = new THREE.Group();
  group.add(front, back);
  return { group, glow };
}
