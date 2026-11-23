// Builds the relief (depth) map for the hero portrait with Depth Anything V2.
// The model weights (~100 MB) are downloaded from Hugging Face on first run and
// cached inside node_modules; nothing from this step ships except depth.bin.
// Run from the project root:  node tools/depth.mjs
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { pipeline, RawImage } from '@huggingface/transformers';

const SRC = 'Young Man Portrait Cutout (1).png';
const OUT_DIR = 'public/head';
const CACHE = 'tools/.cache';
const DW = 512; // output grid width; height follows the photo's aspect

await mkdir(OUT_DIR, { recursive: true });
await mkdir(CACHE, { recursive: true });

const meta = await sharp(SRC).metadata();
const DH = Math.round((DW * meta.height) / meta.width);

// 1. Flatten the cut-out on neutral grey so the model sees a plain studio wall.
const flatPath = `${CACHE}/flat.png`;
await sharp(SRC).flatten({ background: '#8a8a8a' }).png().toFile(flatPath);

// 2. Estimate depth (larger value = nearer to the camera).
console.log('loading depth model…');
const estimator = await pipeline('depth-estimation', 'onnx-community/depth-anything-v2-small', {
  dtype: 'fp32',
});
const image = await RawImage.read(flatPath);
const out = await estimator(image);
const t = out.predicted_depth;
const dims = t.dims.filter((d) => d !== 1);
const [th, tw] = dims.length === 2 ? dims : [t.dims.at(-2), t.dims.at(-1)];
const raw = t.data; // Float32Array, th * tw
console.log(`model output ${tw}x${th}`);

// 3. Bilinear resample to the output grid.
function resample(src, sw, sh, dw, dh) {
  const dst = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const fy = ((y + 0.5) * sh) / dh - 0.5;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy)));
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = Math.max(0, Math.min(1, fy - y0));
    for (let x = 0; x < dw; x++) {
      const fx = ((x + 0.5) * sw) / dw - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx)));
      const x1 = Math.min(sw - 1, x0 + 1);
      const tx = Math.max(0, Math.min(1, fx - x0));
      const a = src[y0 * sw + x0] * (1 - tx) + src[y0 * sw + x1] * tx;
      const b = src[y1 * sw + x0] * (1 - tx) + src[y1 * sw + x1] * tx;
      dst[y * dw + x] = a * (1 - ty) + b * ty;
    }
  }
  return dst;
}
let depth = resample(raw, tw, th, DW, DH);

// 4. Silhouette at the same resolution.
const alphaBuf = await sharp(SRC).ensureAlpha().extractChannel(3).resize(DW, DH, { kernel: 'lanczos3' }).raw().toBuffer();
const inside = new Uint8Array(DW * DH);
for (let i = 0; i < inside.length; i++) inside[i] = alphaBuf[i] > 140 ? 1 : 0;

// 5. Normalise over the figure with robust percentiles.
const vals = [];
for (let i = 0; i < depth.length; i++) if (inside[i]) vals.push(depth[i]);
vals.sort((a, b) => a - b);
const lo = vals[Math.floor(vals.length * 0.005)];
const hi = vals[Math.floor(vals.length * 0.999)];
for (let i = 0; i < depth.length; i++) depth[i] = Math.max(0, Math.min(1, (depth[i] - lo) / (hi - lo)));

// 6. Push the figure's own depth outward past the silhouette (nearest inside
//    value), so the relief does not fall off a cliff at the cut-out edge.
{
  const filled = Uint8Array.from(inside);
  let frontier = [];
  for (let i = 0; i < filled.length; i++) if (filled[i]) frontier.push(i);
  while (frontier.length) {
    const next = [];
    for (const i of frontier) {
      const x = i % DW;
      const y = (i / DW) | 0;
      const nb = [x > 0 ? i - 1 : -1, x < DW - 1 ? i + 1 : -1, y > 0 ? i - DW : -1, y < DH - 1 ? i + DW : -1];
      for (const j of nb) {
        if (j >= 0 && !filled[j]) {
          filled[j] = 1;
          depth[j] = depth[i];
          next.push(j);
        }
      }
    }
    frontier = next;
  }
}

// 7. Light separable blur to take out model noise.
function blur(src, w, h, radius) {
  const k = [];
  const sigma = radius / 2;
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k.push(v);
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = -radius; i <= radius; i++) a += src[y * w + Math.max(0, Math.min(w - 1, x + i))] * k[i + radius];
      tmp[y * w + x] = a;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = -radius; i <= radius; i++) a += tmp[Math.max(0, Math.min(h - 1, y + i)) * w + x] * k[i + radius];
      dst[y * w + x] = a;
    }
  return dst;
}
depth = blur(depth, DW, DH, 3);

// 8. Write: uint16 width, uint16 height, then width*height uint16 samples.
const u16 = new Uint16Array(2 + DW * DH);
u16[0] = DW;
u16[1] = DH;
for (let i = 0; i < depth.length; i++) u16[2 + i] = Math.round(Math.max(0, Math.min(1, depth[i])) * 65535);
await writeFile(`${OUT_DIR}/depth.bin`, Buffer.from(u16.buffer));

// Preview for checking by eye.
const prev = Buffer.alloc(DW * DH);
for (let i = 0; i < depth.length; i++) prev[i] = inside[i] ? Math.round(depth[i] * 255) : 0;
await sharp(prev, { raw: { width: DW, height: DH, channels: 1 } }).png().toFile(`${CACHE}/depth-preview.png`);
console.log(`depth.bin  ${DW}x${DH}  ${((u16.byteLength) / 1024).toFixed(0)} KB`);
