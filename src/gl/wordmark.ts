import * as THREE from 'three';

const FAMILY = '"Bricolage Grotesque Variable", "Arial Narrow", sans-serif';
const S = 440; // font size the words are drawn at, in texture pixels
const PAD = Math.round(S * 0.12);
const LINE = 0.8; // the CSS line-height of .wordmark
const TRACK = -0.035; // its letter-spacing, in em

export interface WordTexture {
  texture: THREE.CanvasTexture;
  /** the word's own box (no padding), in texture pixels */
  boxW: number;
  boxH: number;
  pad: number;
}

/**
 * Draws one half of the wordmark to a texture so the water can bend it.
 * The page keeps the same word in the DOM (invisible) for layout and for
 * screen readers; this must match it, so the caller compares widths.
 *
 * Returns null if this browser cannot draw the condensed face on a canvas.
 */
export function drawWord(text: string, style: 'solid' | 'outline', ink: string, maxAnisotropy: number): WordTexture | null {
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe || !('letterSpacing' in probe)) return null;
  const font = `800 condensed ${S}px ${FAMILY}`;
  const setup = (g: CanvasRenderingContext2D) => {
    g.font = font;
    (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${TRACK * S}px`;
    g.textBaseline = 'alphabetic';
  };
  setup(probe);
  const upper = text.toUpperCase();
  const m = probe.measureText(upper);
  const boxW = Math.ceil(m.width);
  const boxH = Math.round(S * LINE);
  // where CSS puts the baseline in a line box shorter than the font
  const baseline = (boxH - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent;

  const make = () => {
    const cv = document.createElement('canvas');
    cv.width = boxW + PAD * 2;
    cv.height = boxH + PAD * 2;
    const g = cv.getContext('2d')!;
    setup(g);
    return { cv, g };
  };
  const { cv, g } = make();
  const x = PAD;
  const y = PAD + baseline;

  if (style === 'solid') {
    g.fillStyle = ink;
    g.fillText(upper, x, y);
  } else {
    // Outline: stroke, then cut the letter's inside back out. That also removes
    // the stroke's inner half and the font's overlapping contours.
    g.strokeStyle = ink;
    g.lineWidth = S * 0.02;
    g.lineJoin = 'round';
    g.strokeText(upper, x, y);
    g.globalCompositeOperation = 'destination-out';
    g.fillText(upper, x, y);
    g.globalCompositeOperation = 'source-over';

    // a faint grid inside the letters
    const inner = make();
    const step = S * 0.05;
    inner.g.fillStyle = ink;
    for (let gx = 0; gx < inner.cv.width; gx += step) inner.g.fillRect(Math.round(gx), 0, 1.6, inner.cv.height);
    for (let gy = 0; gy < inner.cv.height; gy += step) inner.g.fillRect(0, Math.round(gy), inner.cv.width, 1.6);
    inner.g.globalCompositeOperation = 'destination-in';
    inner.g.fillText(upper, x, y);
    g.globalAlpha = 0.16;
    g.drawImage(inner.cv, 0, 0);
    g.globalAlpha = 1;
  }

  const texture = new THREE.CanvasTexture(cv);
  texture.colorSpace = THREE.NoColorSpace;
  texture.premultiplyAlpha = true;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;
  return { texture, boxW, boxH, pad: PAD };
}
