import * as THREE from 'three';

export interface HeadMeta {
  aspect: number;
  depthScale: number;
  count: number;
  stride: number;
  nose: [number, number];
  face: { u: number; v: number; su: number; sv: number };
}

/**
 * The portrait's depth map and the mapping from photo coordinates
 * (u across, v down, both 0..1) to the head's local space:
 * x in [-aspect, aspect], y in [-1, 1], z in [0, depthScale] toward the viewer.
 */
export class Relief {
  readonly w: number;
  readonly h: number;
  readonly meta: HeadMeta;
  private d: Float32Array;
  private sil: Float32Array | null = null;
  private silW = 0;
  private silH = 0;

  constructor(buffer: ArrayBuffer, meta: HeadMeta) {
    const u16 = new Uint16Array(buffer);
    this.w = u16[0];
    this.h = u16[1];
    this.meta = meta;
    this.d = new Float32Array(this.w * this.h);
    for (let i = 0; i < this.d.length; i++) this.d[i] = u16[2 + i] / 65535;
  }

  sample(u: number, v: number): number {
    return bilinear(this.d, this.w, this.h, u, v);
  }

  point(u: number, v: number, target = new THREE.Vector3()): THREE.Vector3 {
    return target.set((u - 0.5) * 2 * this.meta.aspect, (0.5 - v) * 2, this.sample(u, v) * this.meta.depthScale);
  }

  /**
   * Give the relief the figure's outline (the photo's alpha, any size). Blurred,
   * it says how far inside the figure a point is: 0 outside, ~0.5 on the edge,
   * 1 well inside.
   */
  setSilhouette(alpha: Float32Array, w: number, h: number): void {
    let a = alpha;
    for (let pass = 0; pass < 3; pass++) a = boxBlur(a, w, h, 3);
    this.sil = a;
    this.silW = w;
    this.silH = h;
  }

  /**
   * A plane pushed into relief by the depth map. With `pillow`, the surface
   * falls back to z = 0 at the figure's outline, so a mirrored copy closes it
   * into a solid that can be turned.
   */
  geometry(segmentsX: number, pillow = false): THREE.BufferGeometry {
    const segY = Math.round(segmentsX / this.meta.aspect);
    const g = new THREE.PlaneGeometry(2 * this.meta.aspect, 2, segmentsX, segY);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i);
      const v = 1 - uv.getY(i);
      let z = this.sample(u, v) * this.meta.depthScale;
      if (pillow && this.sil) {
        const inside = bilinear(this.sil, this.silW, this.silH, u, v);
        const t = Math.min(1, Math.max(0, (inside - 0.5) / 0.42));
        z *= Math.sqrt(t * t * (3 - 2 * t));
      }
      pos.setZ(i, z);
    }
    g.computeVertexNormals();
    return g;
  }
}

function bilinear(d: Float32Array, w: number, h: number, u: number, v: number): number {
  const fx = Math.min(w - 1, Math.max(0, u * w - 0.5));
  const fy = Math.min(h - 1, Math.max(0, v * h - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const a = d[y0 * w + x0] * (1 - tx) + d[y0 * w + x1] * tx;
  const b = d[y1 * w + x0] * (1 - tx) + d[y1 * w + x1] * tx;
  return a * (1 - ty) + b * ty;
}

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += src[y * w + Math.min(w - 1, Math.max(0, x + k))];
      tmp[y * w + x] = s / n;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x];
      dst[y * w + x] = s / n;
    }
  return dst;
}
