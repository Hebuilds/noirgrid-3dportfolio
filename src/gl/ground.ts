import * as THREE from 'three';
import type { SharedUniforms } from './shared';
import type { WordTexture } from './wordmark';

export interface Ground {
  mesh: THREE.Mesh;
  uniforms: {
    uVel: THREE.IUniform<THREE.Texture | null>;
    uSim: THREE.IUniform<THREE.Vector2>;
    uView: THREE.IUniform<THREE.Vector2>;
    uNight: THREE.IUniform<number>;
    uWordL: THREE.IUniform<THREE.Texture | null>;
    uWordR: THREE.IUniform<THREE.Texture | null>;
    uRectL: THREE.IUniform<THREE.Vector4>;
    uRectR: THREE.IUniform<THREE.Vector4>;
    uWords: THREE.IUniform<number>;
  };
}

/**
 * Everything behind the figure, drawn through water. The page's hairline grid
 * and the wordmark are painted here, not in CSS, so the same fluid that
 * reveals the panels can bend them: moving the pointer over the open ground
 * drags and lenses the lines like a hand through a shallow pool, with a light
 * and a dark edge where the surface tilts.
 */
export function createGround(shared: SharedUniforms): Ground {
  const uniforms: Ground['uniforms'] = {
    uVel: { value: null },
    uSim: { value: new THREE.Vector2(1, 1) },
    uView: { value: new THREE.Vector2(1, 1) },
    uNight: { value: 0 },
    uWordL: { value: null },
    uWordR: { value: null },
    uRectL: { value: new THREE.Vector4() },
    uRectR: { value: new THREE.Vector4() },
    uWords: { value: 0 },
  };
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uMask: shared.uMask, uInk: shared.uInk },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = position.xy * 0.5 + 0.5;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMask;
      uniform sampler2D uVel;
      uniform sampler2D uWordL;
      uniform sampler2D uWordR;
      uniform vec2 uSim;
      uniform vec2 uView;   // viewport in CSS pixels
      uniform vec4 uRectL;  // x, y, width, height in CSS pixels, y down
      uniform vec4 uRectR;
      uniform float uWords;
      uniform float uNight;
      uniform vec3 uInk;
      varying vec2 vUv;

      const vec3 LIGHT = vec3(0.902, 0.910, 0.882);

      vec4 word(sampler2D tex, vec4 rect, vec2 px) {
        vec2 uv = (px - rect.xy) / rect.zw;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
        return texture2D(tex, vec2(uv.x, 1.0 - uv.y));
      }

      void main() {
        float ratio = uView.y / uView.x;

        // --- the water surface: its height is the fluid's dye, its flow the velocity
        vec2 d = vec2(ratio, 1.0) * 0.02; // a wide step: a smooth swell, not every ripple of the dye
        float hx = texture2D(uMask, vUv + vec2(d.x, 0.0)).r - texture2D(uMask, vUv - vec2(d.x, 0.0)).r;
        float hy = texture2D(uMask, vUv + vec2(0.0, d.y)).r - texture2D(uMask, vUv - vec2(0.0, d.y)).r;
        vec2 slope = vec2(hx, hy);
        float depth = texture2D(uMask, vUv).r;
        // the flow is read a little blurred: raw, its eddies shred the lettering
        vec2 e = 2.2 / uSim;
        vec2 flow = texture2D(uVel, vUv + vec2(e.x, 0.0)).xy + texture2D(uVel, vUv - vec2(e.x, 0.0)).xy
                  + texture2D(uVel, vUv + vec2(0.0, e.y)).xy + texture2D(uVel, vUv - vec2(0.0, e.y)).xy;
        flow = clamp(flow * 0.25 / uSim, -0.6, 0.6);

        // --- look through it: what lies under is seen displaced
        vec2 bend = -slope * 0.024 * vec2(ratio, 1.0) + flow * 0.014;
        vec2 uv = vUv + bend;
        vec2 px = vec2(uv.x, 1.0 - uv.y) * uView;

        // where the dark act's iris has opened (same circle as .night in cinema.css)
        vec2 here = vec2(vUv.x, 1.0 - vUv.y) * uView;
        float iris = uNight * 0.82 * max(uView.x, uView.y);
        float dark = 1.0 - smoothstep(iris - 1.5, iris + 1.5, distance(here, uView * vec2(0.5, 0.44)));

        vec4 col = vec4(0.0); // premultiplied

        // square hairline grid, twelve cells across
        float cell = uView.x / 12.0;
        vec2 toLine = abs(fract(px / cell - 0.5) - 0.5) * cell;
        float line = 1.0 - smoothstep(0.3, 0.95, min(toLine.x, toLine.y));
        float lineA = line * mix(0.065, 0.045, dark);
        col = vec4(mix(uInk, LIGHT, dark) * lineA, lineA);

        // the wordmark
        if (uWords > 0.001) {
          vec4 w = (word(uWordL, uRectL, px) + word(uWordR, uRectR, px)) * uWords * (1.0 - dark);
          col = w + col * (1.0 - w.a);
        }

        // --- the surface itself: a lit edge, a shaded edge, and a faint wet tint
        float lit = dot(-slope, normalize(vec2(-0.6, 0.75)));
        float hi = pow(clamp(lit * 1.5, 0.0, 1.0), 1.6) * mix(0.75, 0.22, dark);
        float sh = clamp(-lit * 1.5, 0.0, 1.0) * 0.15 + smoothstep(0.04, 0.7, depth) * 0.035 + length(flow) * 0.05;
        sh *= 1.0 - dark * 0.6;
        col = vec4(uInk * sh, sh) + col * (1.0 - sh);
        col = vec4(vec3(hi), hi) + col * (1.0 - hi);

        gl_FragColor = col;
      }`,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -10; // first: everything else is drawn over it
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/** Where a word's texture goes on screen, given the box of its (invisible) DOM twin. */
export function placeWord(rect: DOMRect, word: WordTexture, out: THREE.Vector4): void {
  const scale = rect.height / word.boxH;
  const pad = word.pad * scale;
  out.set(rect.left - pad, rect.top - pad, rect.width + pad * 2, rect.height + pad * 2);
}
