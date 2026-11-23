// Lays out the panels that rebuild the head.
// Reads the portrait (silhouette + tones) and public/head/depth.bin, writes
// public/head/panels.bin (Float32, 16 values per panel) and head.json.
// Run from the project root:  node tools/panels.mjs
import sharp from 'sharp';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const SRC = 'Young Man Portrait Cutout (1).png';
const OUT_DIR = 'public/head';
const CACHE = 'tools/.cache';
const DEPTH_SCALE = 0.52; // world units of relief between far and near
const SEED = 20261121;
const STRIDE = 16;

// Materials (must match src/gl/panels.ts)
const BLACK = 0, GRAPHITE = 1, BONE = 2, ACCENT = 3, METAL = 4, DEEP = 5;

await mkdir(CACHE, { recursive: true });

// ---------- inputs ----------
const dbuf = await readFile(`${OUT_DIR}/depth.bin`);
const d16 = new Uint16Array(dbuf.buffer, dbuf.byteOffset, dbuf.byteLength / 2);
const DW = d16[0], DH = d16[1];
const depth = new Float32Array(DW * DH);
for (let i = 0; i < depth.length; i++) depth[i] = d16[2 + i] / 65535;

const meta = await sharp(SRC).metadata();
const ASPECT = meta.width / meta.height;
const rgba = await sharp(SRC).ensureAlpha().resize(DW, DH, { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer();
const alpha = new Float32Array(DW * DH);
const luma = new Float32Array(DW * DH);
const sat = new Float32Array(DW * DH);
for (let i = 0; i < alpha.length; i++) {
  const r = rgba[i * 4] / 255, g = rgba[i * 4 + 1] / 255, b = rgba[i * 4 + 2] / 255;
  alpha[i] = rgba[i * 4 + 3] / 255;
  luma[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  sat[i] = mx > 0 ? (mx - mn) / mx : 0;
}

// ---------- helpers ----------
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function sample(arr, u, v) {
  const fx = clamp(u * DW - 0.5, 0, DW - 1), fy = clamp(v * DH - 0.5, 0, DH - 1);
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = Math.min(DW - 1, x0 + 1), y1 = Math.min(DH - 1, y0 + 1);
  const tx = fx - x0, ty = fy - y0;
  return mix(mix(arr[y0 * DW + x0], arr[y0 * DW + x1], tx), mix(arr[y1 * DW + x0], arr[y1 * DW + x1], tx), ty);
}

function blur(src, radius) {
  const sigma = radius / 2, k = [];
  let sum = 0;
  for (let i = -radius; i <= radius; i++) { const w = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(w); sum += w; }
  const tmp = new Float32Array(src.length), dst = new Float32Array(src.length);
  for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
    let a = 0;
    for (let i = -radius; i <= radius; i++) a += src[y * DW + clamp(x + i, 0, DW - 1)] * k[i + radius];
    tmp[y * DW + x] = a / sum;
  }
  for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
    let a = 0;
    for (let i = -radius; i <= radius; i++) a += tmp[clamp(y + i, 0, DH - 1) * DW + x] * k[i + radius];
    dst[y * DW + x] = a / sum;
  }
  return dst;
}

// value noise for clustering materials and sizes
const NG = 64;
const ngrid = new Float32Array(NG * NG);
{ const r = mulberry32(SEED ^ 0x9e3779b9); for (let i = 0; i < ngrid.length; i++) ngrid[i] = r(); }
function noise(u, v, f) {
  const x = u * f, y = v * f;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const tx = x - x0, ty = y - y0;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const g = (i, j) => ngrid[(((j % NG) + NG) % NG) * NG + (((i % NG) + NG) % NG)];
  return mix(mix(g(x0, y0), g(x0 + 1, y0), sx), mix(g(x0, y0 + 1), g(x0 + 1, y0 + 1), sx), sy);
}

// ---------- derived maps ----------
const depthSmooth = blur(depth, 7); // for calm panel orientations
const curv = new Float32Array(DW * DH);
{
  const ds = blur(depth, 2);
  let mx = 0;
  for (let y = 2; y < DH - 2; y++) for (let x = 2; x < DW - 2; x++) {
    const i = y * DW + x;
    const l = Math.abs(ds[i - 2] + ds[i + 2] + ds[i - 2 * DW] + ds[i + 2 * DW] - 4 * ds[i]);
    curv[i] = l; if (l > mx) mx = l;
  }
  for (let i = 0; i < curv.length; i++) curv[i] = Math.min(1, curv[i] / (mx * 0.35));
}
const curvSmooth = blur(curv, 5);

// Landmarks read off the photo (fractions of width / height).
const FACE = { u: 0.497, v: 0.515, su: 0.105, sv: 0.165 };
const NOSE = { u: 0.497, v: 0.54 };

function region(u, v) {
  const l = sample(luma, u, v), s = sample(sat, u, v);
  const jacket = l > 0.7 && s < 0.18 && v > 0.66;
  const tee = l < 0.14 && v > 0.8 && Math.abs(u - 0.5) < 0.16;
  const fu = (u - FACE.u) / FACE.su, fv = (v - FACE.v) / FACE.sv;
  const face = Math.exp(-0.5 * (fu * fu + fv * fv));
  const hair = !jacket && !tee && l < 0.2 && v < 0.42;
  return { jacket, tee, face, hair, l };
}

// How fine the panels should be here (0 coarse … 1 finest).
function importance(u, v) {
  const r = region(u, v);
  if (r.jacket) return 0.08 + 0.2 * noise(u, v, 9);
  if (r.tee) return 0.3;
  let imp = 0.5 + 0.46 * Math.pow(r.face, 0.6) + 0.35 * sample(curvSmooth, u, v);
  if (r.hair) imp = 0.46 + 0.26 * noise(u, v, 14);
  imp += (noise(u + 3.1, v + 1.7, 11) - 0.5) * 0.42; // pockets of fine and coarse
  return clamp(imp, 0, 1);
}

function coverage(u0, v0, u1, v1) {
  let n = 0;
  const N = 4;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = mix(u0, u1, (i + 0.5) / N), v = mix(v0, v1, (j + 0.5) / N);
    if (sample(alpha, u, v) > 0.5) n++;
  }
  return n / (N * N);
}

// ---------- subdivision ----------
const WORLD_W = 2 * ASPECT, WORLD_H = 2;
const rects = [];
function split(u0, v0, u1, v1, level) {
  const cov = coverage(u0, v0, u1, v1);
  const w = (u1 - u0) * WORLD_W, h = (v1 - v0) * WORLD_H;
  if (cov === 0 && Math.max(w, h) < 0.5) return;
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  const imp = importance(uc, vc);
  const target = mix(0.19, 0.023, Math.pow(imp, 0.8)) * mix(0.72, 1.35, rand());
  const long = Math.max(w, h), short = Math.min(w, h);
  const mustSplit = long > target || (cov < 1 && cov > 0 && long > 0.045) || long / short > 3.2;
  if (mustSplit && long > 0.02 && level < 16) {
    // Mostly cut the long side; now and then cut the short side to make strips.
    let cutWide = w >= h;
    if (long / short < 1.5 && rand() < 0.16) cutWide = !cutWide;
    const t = mix(0.36, 0.64, rand());
    if (cutWide) {
      const um = mix(u0, u1, t);
      split(u0, v0, um, v1, level + 1); split(um, v0, u1, v1, level + 1);
    } else {
      const vm = mix(v0, v1, t);
      split(u0, v0, u1, vm, level + 1); split(u0, vm, u1, v1, level + 1);
    }
    return;
  }
  if (cov >= 0.5) rects.push({ u0, v0, u1, v1, imp });
}
split(0, 0, 1, 1, 0);

// ---------- panels ----------
const out = new Float32Array(rects.length * STRIDE);
const preview = Buffer.alloc(meta.width * meta.height * 3, 0);
for (let i = 0; i < preview.length; i += 3) { preview[i] = 230; preview[i + 1] = 232; preview[i + 2] = 225; }
const COLORS = [[20, 24, 22], [46, 50, 48], [240, 241, 236], [224, 58, 47], [104, 110, 107], [46, 111, 88]];
const counts = [0, 0, 0, 0, 0, 0];
const GAP = 0.0055;
const MAX_TILT = (40 * Math.PI) / 180;

rects.forEach((r, idx) => {
  const uc = (r.u0 + r.u1) / 2, vc = (r.v0 + r.v1) / 2;
  const w = (r.u1 - r.u0) * WORLD_W, h = (r.v1 - r.v0) * WORLD_H;

  // position: mean relief height under the panel
  let z = 0;
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) z += sample(depth, mix(r.u0, r.u1, (i + 0.5) / 3), mix(r.v0, r.v1, (j + 0.5) / 3));
  z = (z / 9) * DEPTH_SCALE;
  const px = (uc - 0.5) * WORLD_W, py = (0.5 - vc) * WORLD_H;

  // normal from the calm relief
  const du = Math.max((r.u1 - r.u0) / 2, 2 / DW), dv = Math.max((r.v1 - r.v0) / 2, 2 / DH);
  const dzdx = ((sample(depthSmooth, uc + du, vc) - sample(depthSmooth, uc - du, vc)) * DEPTH_SCALE) / (2 * du * WORLD_W);
  const dzdy = -((sample(depthSmooth, uc, vc + dv) - sample(depthSmooth, uc, vc - dv)) * DEPTH_SCALE) / (2 * dv * WORLD_H);
  let nx = -dzdx, ny = -dzdy, nz = 1;
  // a little disorder so neighbouring panels catch the light differently
  nx += (rand() - 0.5) * 0.09; ny += (rand() - 0.5) * 0.09;
  let len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
  const tilt = Math.acos(clamp(nz, -1, 1));
  if (tilt > MAX_TILT) {
    const s = Math.tan(MAX_TILT) / Math.tan(tilt);
    nx *= s; ny *= s; len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
  }
  // tangent: world X flattened onto the panel
  let tx = 1 - nx * nx, ty = -nx * ny, tz = -nx * nz;
  len = Math.hypot(tx, ty, tz); tx /= len; ty /= len; tz /= len;
  // bitangent = n × t
  const by = nz * tx - nx * tz;

  const layerRoll = rand();
  const layer = layerRoll < 0.56 ? 0 : layerRoll < 0.87 ? 1 : 2;
  const grow = layer === 2 ? 1.1 : layer === 1 ? 1.02 : 1;
  const pw = Math.max(0.012, (w / Math.max(0.76, Math.abs(tx))) * grow - GAP);
  const ph = Math.max(0.012, (h / Math.max(0.76, Math.abs(by))) * grow - GAP);
  const thick = mix(0.006, 0.014, rand());
  const lift = 0.012 + layer * 0.013 + rand() * 0.004;

  // material
  const reg = region(uc, vc);
  const n1 = noise(uc + 0.37, vc + 0.11, 7), n2 = noise(uc + 5.3, vc + 2.9, 16);
  // a paper band running from the left temple down to the right jaw
  const band = 1 - smooth(0.02, 0.085, Math.abs((uc - 0.455) - (vc - 0.36) * 0.2));
  let mat;
  const roll = rand();
  if (reg.jacket) mat = roll < 0.8 ? BONE : roll < 0.93 ? METAL : GRAPHITE;
  else if (reg.tee) mat = roll < 0.8 ? BLACK : GRAPHITE;
  else if (reg.hair) mat = roll < 0.58 ? BLACK : roll < 0.9 ? GRAPHITE : METAL;
  else {
    const pBone = clamp(0.05 + 0.62 * band * smooth(0.3, 0.62, n1 + 0.25 * band) + 0.16 * smooth(0.7, 0.86, n1), 0, 0.85);
    if (roll < pBone) mat = BONE;
    else { const r2 = rand(); mat = r2 < 0.5 ? BLACK : r2 < 0.86 ? GRAPHITE : METAL; }
  }
  // the deep colour gathers in patches; the accent is a rare chip
  const n3 = noise(uc + 9.1, vc + 4.4, 9);
  if ((mat === BLACK || mat === GRAPHITE) && !reg.tee && n3 > 0.6 && rand() < 0.62) mat = DEEP;
  if (!reg.jacket && n2 > 0.86 && rand() < 0.42) mat = ACCENT;
  counts[mat]++;

  // print cell: 0-23 text, 24-39 glyphs, 40-51 marks, 52-63 code, -1 blank
  let cell = -1;
  const cr = rand();
  const pick = (a, b) => a + Math.floor(rand() * (b - a + 1));
  if (mat === BONE) cell = cr < 0.5 ? pick(0, 23) : cr < 0.72 ? pick(52, 63) : cr < 0.86 ? pick(40, 51) : cr < 0.95 ? pick(24, 39) : -1;
  else if (mat === ACCENT || mat === DEEP) cell = cr < 0.6 ? pick(24, 39) : cr < 0.85 ? pick(40, 51) : -1;
  else if (mat === METAL) cell = cr < 0.25 ? pick(40, 51) : -1;
  else cell = cr < 0.2 ? pick(40, 51) : cr < 0.36 ? pick(0, 23) : cr < 0.45 ? pick(52, 63) : cr < 0.5 ? pick(24, 39) : -1;

  const o = idx * STRIDE;
  out[o] = px; out[o + 1] = py; out[o + 2] = z;
  out[o + 3] = nx; out[o + 4] = ny; out[o + 5] = nz;
  out[o + 6] = tx; out[o + 7] = ty; out[o + 8] = tz;
  out[o + 9] = pw; out[o + 10] = ph; out[o + 11] = thick;
  out[o + 12] = lift; out[o + 13] = mat; out[o + 14] = cell; out[o + 15] = rand();

  // flat preview
  const x0 = Math.round(r.u0 * meta.width) + 1, x1 = Math.round(r.u1 * meta.width) - 1;
  const y0 = Math.round(r.v0 * meta.height) + 1, y1 = Math.round(r.v1 * meta.height) - 1;
  const shade = 0.8 + 0.2 * (layer / 2);
  const c = COLORS[mat];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const p = (y * meta.width + x) * 3;
    preview[p] = c[0] * shade; preview[p + 1] = c[1] * shade; preview[p + 2] = c[2] * shade;
  }
});

await writeFile(`${OUT_DIR}/panels.bin`, Buffer.from(out.buffer));
await writeFile(
  `${OUT_DIR}/head.json`,
  JSON.stringify({ aspect: ASPECT, depthScale: DEPTH_SCALE, count: rects.length, stride: STRIDE, nose: [NOSE.u, NOSE.v], face: FACE }, null, 2),
);
await sharp(preview, { raw: { width: meta.width, height: meta.height, channels: 3 } }).png().toFile(`${CACHE}/panels-preview.png`);
console.log(`panels: ${rects.length}  black ${counts[0]} graphite ${counts[1]} bone ${counts[2]} accent ${counts[3]} metal ${counts[4]} deep ${counts[5]}`);
console.log(`panels.bin ${(out.byteLength / 1024).toFixed(0)} KB`);
