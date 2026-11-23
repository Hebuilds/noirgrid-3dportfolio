// Prepares the hero portrait: upscale the cut-out, keep its alpha, export WebP.
// Run from the project root:  node tools/prep-portrait.mjs
import sharp from 'sharp';
import { mkdir, writeFile, stat } from 'node:fs/promises';

const SRC = 'Young Man Portrait Cutout (1).png';
const OUT_DIR = 'public/head';
const SCALE = 1.5;

await mkdir(OUT_DIR, { recursive: true });

const meta = await sharp(SRC).metadata();
const W = Math.round(meta.width * SCALE);
const H = Math.round(meta.height * SCALE);

// Resize in premultiplied space (sharp does this for us) so the soft hair edge
// does not pick up colour from fully transparent pixels.
await sharp(SRC)
  .ensureAlpha()
  .resize(W, H, { kernel: 'lanczos3' })
  .sharpen({ sigma: 0.6, m1: 0.4, m2: 1.2 })
  .webp({ quality: 90, alphaQuality: 100, effort: 6, smartSubsample: true })
  .toFile(`${OUT_DIR}/portrait.webp`);

// Soft shadow of the figure for the light ground: the silhouette, padded so
// the blur is not clipped at the photo's edge, then blurred.
const SW = 512;
const SH = Math.round((SW * meta.height) / meta.width);
const PAD = 64;
{
  const alpha = await sharp(SRC).ensureAlpha().extractChannel(3).resize(SW, SH).raw().toBuffer();
  const PW = SW + 2 * PAD;
  const PH = SH + 2 * PAD;
  const padded = Buffer.alloc(PW * PH, 0);
  for (let y = 0; y < SH; y++) alpha.copy(padded, (y + PAD) * PW + PAD, y * SW, (y + 1) * SW);
  await sharp(padded, { raw: { width: PW, height: PH, channels: 1 } })
    .blur(15)
    .webp({ quality: 82 })
    .toFile(`${OUT_DIR}/shadow.webp`);
}

const meta2 = { shadowPadX: PAD / SW, shadowPadY: PAD / SH,  width: W, height: H, sourceWidth: meta.width, sourceHeight: meta.height };
await writeFile(`${OUT_DIR}/portrait.json`, JSON.stringify(meta2, null, 2));

const { size } = await stat(`${OUT_DIR}/portrait.webp`);
console.log(`portrait.webp  ${W}x${H}  ${(size / 1024).toFixed(0)} KB`);
