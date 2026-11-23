import * as THREE from 'three';
import { REVEAL_GLSL, type SharedUniforms } from './shared';

export interface PanelGrid {
  cols: number;
  rows: number;
  /** two values per panel: the column and row it flies to, or -1 if it sits out */
  cells: Float32Array;
}

export interface Panels {
  mesh: THREE.Mesh;
  /** 0 on the head … 1 loose, in orbit */
  detach: THREE.IUniform<number>;
  /** 0 … 1 laid flat as a mosaic of the portrait */
  grid: THREE.IUniform<number>;
  /** 0 … 1 keep loose panels from passing in front of the project cards */
  clear: THREE.IUniform<number>;
}

/**
 * The panels that rebuild the head. One draw call: a unit box instanced once
 * per panel. Each panel has three poses and blends between them:
 *   home  — on the head, appearing where the reveal mask says
 *   orbit — loose, circling the head
 *   grid  — flat, one cell of a mosaic of the portrait
 *
 * panels.bin layout (16 floats each):
 *   pos xyz, normal xyz, tangent xyz, width, height, thickness, lift,
 *   material, print cell, seed
 */
export function createPanels(
  data: Float32Array,
  stride: number,
  atlas: THREE.Texture,
  map: THREE.Texture,
  aspect: number,
  grid: PanelGrid,
  center: THREE.Vector3,
  shared: SharedUniforms,
): Panels {
  const count = Math.floor(data.length / stride);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = box.index;
  geo.setAttribute('position', box.attributes.position);
  geo.setAttribute('normal', box.attributes.normal);
  geo.instanceCount = count;

  const iPos = new Float32Array(count * 3);
  const iNrm = new Float32Array(count * 3);
  const iTan = new Float32Array(count * 3);
  const iSize = new Float32Array(count * 4);
  const iInfo = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const o = i * stride;
    iPos.set(data.subarray(o, o + 3), i * 3);
    iNrm.set(data.subarray(o + 3, o + 6), i * 3);
    iTan.set(data.subarray(o + 6, o + 9), i * 3);
    iSize.set(data.subarray(o + 9, o + 13), i * 4);
    iInfo.set(data.subarray(o + 13, o + 16), i * 3);
  }
  geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 3));
  geo.setAttribute('iNrm', new THREE.InstancedBufferAttribute(iNrm, 3));
  geo.setAttribute('iTan', new THREE.InstancedBufferAttribute(iTan, 3));
  geo.setAttribute('iSize', new THREE.InstancedBufferAttribute(iSize, 4));
  geo.setAttribute('iInfo', new THREE.InstancedBufferAttribute(iInfo, 3));
  geo.setAttribute('iCell', new THREE.InstancedBufferAttribute(grid.cells, 2));

  const detach = { value: 0 };
  const gridAmount = { value: 0 };
  const clear = { value: 0 };

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlas },
      uMap: { value: map },
      uAspect: { value: aspect },
      uTone: { value: 0.55 },
      uDetach: detach,
      uGrid: gridAmount,
      uClear: clear,
      uGridDim: { value: new THREE.Vector2(grid.cols, grid.rows) },
      uCenter: { value: center },
      uMask: shared.uMask,
      uFlood: shared.uFlood,
      uFloodOrigin: shared.uFloodOrigin,
      uInvert: shared.uInvert,
      uTime: shared.uTime,
      uDeep: shared.uDeep,
      uAccent: shared.uAccent,
    },
    vertexShader: /* glsl */ `
      attribute vec3 iPos;
      attribute vec3 iNrm;
      attribute vec3 iTan;
      attribute vec4 iSize; // width, height, thickness, lift
      attribute vec3 iInfo; // material, print cell, seed
      attribute vec2 iCell; // mosaic column, row
      uniform sampler2D uMask;
      uniform sampler2D uMap;
      uniform float uAspect;
      uniform float uTime;
      uniform float uDetach;
      uniform float uGrid;
      uniform float uClear;
      uniform vec2 uGridDim;
      uniform vec3 uCenter;
      varying float vLum;
      varying vec3 vForm;
      varying vec3 vN;
      varying vec3 vView;
      varying vec2 vFace;
      varying float vTop;
      varying vec3 vInfo;
      varying vec2 vSize;
      varying float vP;
      varying float vLift;
      varying float vGrid;
      varying float vGridLum;
      ${REVEAL_GLSL}

      const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

      float backOut(float t) {
        float c1 = 1.70158;
        float c3 = c1 + 1.0;
        float u = t - 1.0;
        return 1.0 + c3 * u * u * u + c1 * u * u;
      }

      vec3 turn(vec3 v, vec3 axis, float a) {
        return mix(dot(axis, v) * axis, v, cos(a)) + cross(axis, v) * sin(a);
      }

      void main() {
        vec3 N = normalize(iNrm);
        vec3 T = normalize(iTan - N * dot(iTan, N));
        vec3 B = cross(N, T);
        float seed = iInfo.z;
        float h1 = fract(seed * 17.13);
        float h2 = fract(seed * 29.71);
        float h3 = fract(seed * 43.37);
        float radial = clamp(length(iPos.xy - uFloodOrigin) / 1.5, 0.0, 1.0);

        // ---------- home: on the head ----------
        vec4 cc = projectionMatrix * modelViewMatrix * vec4(iPos + N * iSize.w, 1.0);
        float m = texture2D(uMask, cc.xy / cc.w * 0.5 + 0.5).r;
        m = revealAt(m, iPos.xy);
        float p = smoothstep(0.10, 0.48, m + (seed - 0.5) * 0.16);
        float s = max(backOut(p), 0.0);

        vec3 box = position * vec3(iSize.x, iSize.y, iSize.z);
        vec3 lp = box;
        vec3 ln = normal;
        // each panel turns into place about one of its own axes
        float ang = (1.0 - p) * 2.3 * (fract(seed * 7.31) > 0.5 ? 1.0 : -1.0);
        float ca = cos(ang);
        float sa = sin(ang);
        if (fract(seed * 3.17) > 0.5) {
          lp = vec3(lp.x, ca * lp.y - sa * lp.z, sa * lp.y + ca * lp.z);
          ln = vec3(ln.x, ca * ln.y - sa * ln.z, sa * ln.y + ca * ln.z);
        } else {
          lp = vec3(ca * lp.x + sa * lp.z, lp.y, -sa * lp.x + ca * lp.z);
          ln = vec3(ca * ln.x + sa * ln.z, ln.y, -sa * ln.x + ca * ln.z);
        }
        lp *= s;
        float lift = mix(-0.02, iSize.w, p) + 0.5 * iSize.z;
        lift += 0.0028 * sin(uTime * 1.15 + seed * 40.0) * p;

        vec3 centre = iPos + N * lift;
        vec3 off = T * lp.x + B * lp.y + N * lp.z;
        vec3 nrm = T * ln.x + B * ln.y + N * ln.z;

        // ---------- orbit: loose, circling the head ----------
        float a = clamp(uDetach * 1.9 - (radial * 0.55 + h1 * 0.45) * 0.9, 0.0, 1.0);
        float ae = a * a * (3.0 - 2.0 * a);
        float oang = h1 * 6.2832 + uTime * (0.035 + 0.07 * h2);
        float orad = mix(1.02, 2.3, h2 * h2 * 0.8 + h3 * 0.2);
        vec3 orb = vec3(sin(oang) * orad, (h3 - 0.5) * 1.75 + 0.1 * sin(oang * 2.0 + h1 * 6.0), cos(oang) * orad * 0.92);
        orb = turn(orb, vec3(1.0, 0.0, 0.0), 0.3) + uCenter;
        // while a project card is up, nothing circles between it and the camera
        orb.z = mix(orb.z, min(orb.z, uCenter.z + 0.2), uClear);
        // straight out along its own normal first, then into the swarm
        centre = mix(centre, orb, ae) + N * sin(a * 3.14159) * 0.34;
        vec3 axis = normalize(vec3(h1 - 0.5, h2 - 0.5, h3 - 0.5) + 0.001);
        float spin = uTime * (0.22 + 0.55 * h2) + seed * 20.0;
        off = mix(off, turn(box * 1.2, axis, spin), ae);
        nrm = mix(nrm, turn(normal, axis, spin), ae);

        // ---------- grid: flat, one cell of the mosaic ----------
        float hasCell = step(0.0, iCell.x);
        float g = clamp(uGrid * 1.7 - (h2 * 0.4 + radial * 0.3), 0.0, 1.0);
        float ge = g * g * (3.0 - 2.0 * g);
        vec2 pitch = vec2(2.0 * uAspect / uGridDim.x, 2.0 / uGridDim.y);
        vec2 cuv = vec2((iCell.x + 0.5) / uGridDim.x, 1.0 - (iCell.y + 0.5) / uGridDim.y);
        vec3 cellPos = vec3((cuv.x - 0.5) * 2.0 * uAspect, (cuv.y - 0.5) * 2.0, 0.2);
        vec4 cs = texture2D(uMap, cuv);
        vec2 tile = pitch * 0.86;
        centre = mix(centre, mix(centre, cellPos, hasCell), ge);
        off = mix(off, position * vec3(tile, 0.014) * hasCell, ge);
        nrm = normalize(mix(nrm, normal, ge));

        vec4 mv = modelViewMatrix * vec4(centre + off, 1.0);

        // the photograph's own light and dark at the panel's home, so the face survives in panels
        vec3 src = texture2D(uMap, vec2(iPos.x / (2.0 * uAspect) + 0.5, iPos.y * 0.5 + 0.5)).rgb;
        vLum = dot(src, LUMA);
        vGridLum = dot(cs.rgb, LUMA) / max(cs.a, 0.001);
        vGrid = ge;
        vForm = normalMatrix * mix(N, nrm, max(ae, ge));
        vView = mv.xyz;
        vN = normalMatrix * nrm;
        vFace = position.xy;
        vTop = step(0.5, normal.z);
        vInfo = iInfo;
        vSize = mix(iSize.xy, tile, ge);
        vP = max(p, max(ae, ge));
        vLift = iSize.w;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      uniform float uTone;
      uniform vec3 uDeep;
      uniform vec3 uAccent;
      varying float vLum;
      varying vec3 vForm;
      varying vec3 vN;
      varying vec3 vView;
      varying vec2 vFace;
      varying float vTop;
      varying vec3 vInfo;
      varying vec2 vSize;
      varying float vP;
      varying float vLift;
      varying float vGrid;
      varying float vGridLum;

      const vec3 INK = vec3(0.055, 0.078, 0.067);
      const vec3 PAPER = vec3(0.945, 0.948, 0.925);

      void main() {
        if (vP < 0.004) discard;
        float mat = vInfo.x;
        float cell = vInfo.y;
        float seed = vInfo.z;

        vec3 base;
        float gloss;
        float shin = 22.0;
        // 0 black, 1 graphite, 2 paper, 3 accent, 4 metal, 5 deep colour
        if (mat < 0.5)      { base = vec3(0.060, 0.074, 0.068); gloss = 0.60; }
        else if (mat < 1.5) { base = vec3(0.165, 0.185, 0.178); gloss = 0.42; }
        else if (mat < 2.5) { base = PAPER;                     gloss = 0.05; }
        else if (mat < 3.5) { base = uAccent;                   gloss = 0.30; }
        else if (mat < 4.5) { base = vec3(0.400, 0.425, 0.415); gloss = 0.95; shin = 46.0; }
        else                { base = uDeep;                     gloss = 0.38; }
        bool paper = mat > 1.5 && mat < 2.5;
        bool accent = mat > 2.5 && mat < 3.5;
        bool coloured = accent || mat > 4.5;
        base *= 0.9 + 0.2 * fract(seed * 91.7);

        vec3 N = normalize(vN);
        vec3 V = normalize(-vView);
        vec3 L = normalize(vec3(-0.45, 0.65, 0.62));
        vec3 H = normalize(L + V);
        float nl = max(dot(N, L), 0.0);
        float nh = max(dot(N, H), 0.0);
        vec3 R = reflect(-V, N);
        float soft = smoothstep(0.30, 0.96, dot(R, normalize(vec3(-0.25, 0.75, 0.6))));
        float rim = pow(1.0 - max(dot(N, V), 0.0), 2.5) * max(dot(N, normalize(vec3(0.85, 0.2, -0.15))), 0.0);

        // large-scale form light from the smooth surface, detail light from the panel itself
        float form = max(dot(normalize(vForm), L), 0.0);
        float shade = 0.20 + 0.55 * nl + 0.50 * form;
        if (paper) shade = max(shade, 0.62);
        if (coloured) shade = max(shade, 0.78);
        float tone = paper ? 0.80 + 0.35 * vLum : coloured ? 0.85 + 0.4 * vLum : 0.50 + 1.55 * vLum;
        vec3 col = base * shade * mix(1.0, tone, uTone);
        vec3 shine = vec3(0.78, 0.82, 0.80) * gloss * (pow(nh, shin) * 0.85 + soft * 0.17) + vec3(0.9, 0.93, 0.9) * rim * 0.22;
        col += shine;

        if (vTop > 0.5) {
          vec2 halfSize = vSize * 0.5;
          vec2 pw = vFace * vSize;
          vec2 toEdge = halfSize - abs(pw);
          float edge = min(toEdge.x, toEdge.y);
          float bevel = 1.0 - smoothstep(0.0, 0.0034, edge);
          vec2 dir = toEdge.x < toEdge.y ? vec2(sign(pw.x), 0.0) : vec2(0.0, sign(pw.y));
          float lit = dot(dir, normalize(vec2(-0.6, 0.8)));
          col += bevel * lit * (paper ? 0.10 : 0.07);

          if (cell > -0.5) {
            float longSide = max(vSize.x, vSize.y);
            vec2 q = pw / longSide / 0.9 + 0.5;
            if (fract(seed * 5.7) > 0.82) q = vec2(q.y, 1.0 - q.x);
            float inside = step(0.0, q.x) * step(q.x, 1.0) * step(0.0, q.y) * step(q.y, 1.0);
            float c = floor(cell + 0.5);
            vec2 cr = vec2(mod(c, 8.0), floor(c / 8.0));
            vec2 auv = vec2((cr.x + q.x) / 8.0, 1.0 - (cr.y + 1.0 - q.y) / 8.0);
            float ink = texture2D(uAtlas, auv).r * inside * (1.0 - vGrid);
            vec3 inkCol;
            float inkAmt = 0.9;
            if (mat < 1.5)      { inkCol = vec3(0.64, 0.67, 0.65) * (0.55 + 0.6 * nl); inkAmt = 0.62; }
            else if (paper)     { inkCol = vec3(0.06, 0.075, 0.07); }
            else if (coloured)  { inkCol = vec3(0.96, 0.97, 0.94); }
            else                { inkCol = vec3(0.07, 0.085, 0.08); inkAmt = 0.7; }
            col = mix(col, inkCol, ink * inkAmt);
          }
        } else {
          col *= 0.5;
        }

        // lower layers sit in the shade of the ones above them
        col *= mix(0.78, 1.05, clamp((vLift - 0.012) / 0.03, 0.0, 1.0));
        // panels arrive in the deep colour, then settle into their material
        col = mix(uDeep * 1.25 + 0.04, col, smoothstep(0.0, 0.62, vP));

        // as a mosaic, each tile takes the portrait's tone at its cell:
        // ink in the shadows, the deep colour in the mid-tones, paper in the lights
        float gl = floor(clamp(vGridLum, 0.0, 1.0) * 7.0 + 0.5) / 7.0;
        vec3 mosaic = gl < 0.4 ? mix(INK, uDeep, gl / 0.4) : mix(uDeep, PAPER, (gl - 0.4) / 0.6);
        if (accent) mosaic = uAccent;
        mosaic *= vTop > 0.5 ? 0.84 + 0.2 * nl : 0.5;
        col = mix(col, mosaic + shine * 0.3, vGrid);

        gl_FragColor = vec4(col, 1.0);
      }`,
    // In the transparent queue only so it draws after the photo; it is opaque.
    transparent: true,
    blending: THREE.NoBlending,
    depthWrite: true,
    depthTest: true,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  return { mesh, detach, grid: gridAmount, clear };
}

/**
 * Chooses a mosaic for the portrait with about as many filled cells as there
 * are panels, and gives each panel a cell. Panels and cells are both walked
 * top to bottom, so a panel lands roughly below where it sat on the head.
 */
export function buildPanelGrid(image: CanvasImageSource, data: Float32Array, stride: number, aspect: number): PanelGrid {
  const count = Math.floor(data.length / stride);
  // read the outline once, small; every candidate grid is sampled from it
  const SW = 252;
  const SH = Math.round(SW / aspect);
  const cv = document.createElement('canvas');
  cv.width = SW;
  cv.height = SH;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, SW, SH);
  const px = ctx.getImageData(0, 0, SW, SH).data;
  const inside = (u: number, v: number) => px[(Math.min(SH - 1, Math.floor(v * SH)) * SW + Math.min(SW - 1, Math.floor(u * SW))) * 4 + 3] > 128;

  let cols = 84;
  let rows = 0;
  let filled: number[] = [];
  for (; cols >= 24; cols -= 1) {
    rows = Math.round(cols / aspect);
    filled = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (inside((c + 0.5) / cols, (r + 0.5) / rows)) filled.push(r * cols + c);
    if (filled.length <= count) break;
  }

  // panels in reading order of where they sit on the head
  const order = Array.from({ length: count }, (_, i) => i);
  const band = (i: number) => Math.floor((0.5 - data[i * stride + 1] / 2) * rows);
  order.sort((a, b) => band(a) - band(b) || data[a * stride] - data[b * stride]);

  const cells = new Float32Array(count * 2).fill(-1);
  for (let k = 0; k < filled.length && k < count; k++) {
    const i = order[k];
    cells[i * 2] = filled[k] % cols;
    cells[i * 2 + 1] = Math.floor(filled[k] / cols);
  }
  return { cols, rows, cells };
}
