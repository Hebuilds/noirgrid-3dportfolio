import * as THREE from 'three';
import { PRINT } from '../content';

/**
 * Draws the micro-print that sits on the panels: an 8 x 8 sheet of cells,
 * white ink on black (the shader tints it per material).
 *   0-23 text blocks · 24-39 large glyphs · 40-51 technical marks · 52-63 code
 */
export async function buildAtlas(maxAnisotropy: number): Promise<THREE.CanvasTexture> {
  const MONO = '"Martian Mono Variable", ui-monospace, monospace';
  const DISPLAY = '"Bricolage Grotesque Variable", "Arial Narrow", sans-serif';
  try {
    await Promise.all([
      document.fonts.load(`500 12px ${MONO}`),
      document.fonts.load(`700 12px ${MONO}`),
      document.fonts.load(`800 100px ${DISPLAY}`),
    ]);
  } catch {
    /* fall back to system fonts */
  }

  const S = 2048;
  const N = 8;
  const C = S / N;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);

  let seed = 1337;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];
  const P = 14; // padding inside a cell

  const textBlock = (i: number) => {
    g.font = `700 21px ${MONO}`;
    g.fillText(PRINT.heads[i % PRINT.heads.length], P, P + 22);
    g.fillRect(P, P + 34, C - 2 * P, 2);
    g.font = `500 12.5px ${MONO}`;
    let y = P + 58;
    while (y < C - P - 26) {
      g.fillText(pick(PRINT.lines), P, y);
      y += 19;
    }
    g.font = `700 12.5px ${MONO}`;
    const no = String(Math.floor(rnd() * 1274)).padStart(4, '0');
    g.fillText(`№ ${no}`, P, C - P - 2);
    g.fillRect(C - P - 34, C - P - 14, 34, 12);
  };

  const glyph = (i: number) => {
    const ch = PRINT.glyphs[i % PRINT.glyphs.length];
    g.font = `800 ${ch.length > 1 ? 150 : 210}px ${DISPLAY}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(ch, C / 2, C / 2 + 12);
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.font = `700 12.5px ${MONO}`;
    g.fillText(`NG—${String(i + 1).padStart(2, '0')}`, P, P + 14);
  };

  const mark = (i: number) => {
    const c = C / 2;
    g.lineWidth = 3;
    switch (i % 12) {
      case 0: // crosshair
        g.beginPath();
        g.arc(c, c, 58, 0, Math.PI * 2);
        g.moveTo(c - 92, c); g.lineTo(c + 92, c);
        g.moveTo(c, c - 92); g.lineTo(c, c + 92);
        g.stroke();
        break;
      case 1: // concentric rings
        for (let r = 16; r < 104; r += 16) { g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke(); }
        break;
      case 2: // dot grid
        for (let y = P + 10; y < C - P; y += 22) for (let x = P + 10; x < C - P; x += 22) g.fillRect(x - 3, y - 3, 6, 6);
        break;
      case 3: { // barcode
        let x = P;
        while (x < C - P) { const w = 2 + Math.floor(rnd() * 8); g.fillRect(x, P + 26, w, C - 2 * P - 60); x += w + 2 + Math.floor(rnd() * 6); }
        g.font = `700 12.5px ${MONO}`;
        g.fillText('0 250 2026 11 21', P, C - P - 4);
        break;
      }
      case 4: // ruler
        for (let x = P, k = 0; x < C - P; x += 9, k++) g.fillRect(x, c - (k % 5 === 0 ? 34 : 15), 2, k % 5 === 0 ? 68 : 30);
        break;
      case 5: { // corner brackets
        const a = P + 6, b = C - P - 6, L = 46;
        g.beginPath();
        g.moveTo(a, a + L); g.lineTo(a, a); g.lineTo(a + L, a);
        g.moveTo(b - L, a); g.lineTo(b, a); g.lineTo(b, a + L);
        g.moveTo(b, b - L); g.lineTo(b, b); g.lineTo(b - L, b);
        g.moveTo(a + L, b); g.lineTo(a, b); g.lineTo(a, b - L);
        g.stroke();
        g.fillRect(c - 5, c - 5, 10, 10);
        break;
      }
      case 6: // block matrix
        for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) if (rnd() > 0.5) g.fillRect(P + 8 + x * 24, P + 8 + y * 24, 21, 21);
        break;
      case 7: // arrows
        g.font = `800 62px ${DISPLAY}`;
        for (let r = 0; r < 3; r++) g.fillText('→ → →', P, P + 62 + r * 72);
        break;
      case 8: // hatch
        g.beginPath();
        for (let k = -C; k < C; k += 16) { g.moveTo(k, C); g.lineTo(k + C, 0); }
        g.stroke();
        break;
      case 9: // grid
        g.beginPath();
        for (let k = P; k <= C - P; k += (C - 2 * P) / 6) { g.moveTo(k, P); g.lineTo(k, C - P); g.moveTo(P, k); g.lineTo(C - P, k); }
        g.stroke();
        g.fillRect(P + ((C - 2 * P) / 6) * 2, P + ((C - 2 * P) / 6) * 3, (C - 2 * P) / 6, (C - 2 * P) / 6);
        break;
      case 10: // wave
        g.beginPath();
        for (let x = P; x <= C - P; x += 2) { const y = c + Math.sin((x / C) * Math.PI * 6) * 56; if (x === P) g.moveTo(x, y); else g.lineTo(x, y); }
        g.stroke();
        break;
      default: // plus field
        g.font = `700 30px ${MONO}`;
        for (let y = P + 30; y < C - P; y += 44) for (let x = P + 4; x < C - P - 16; x += 44) g.fillText('+', x, y);
    }
  };

  const code = (i: number) => {
    g.font = `500 13.5px ${MONO}`;
    let y = P + 18;
    let k = i * 3;
    while (y < C - P) {
      g.globalAlpha = 0.55;
      g.fillText(String((k % 97) + 1).padStart(2, '0'), P, y);
      g.globalAlpha = 1;
      g.fillText(PRINT.code[k % PRINT.code.length], P + 32, y);
      y += 22;
      k++;
    }
  };

  for (let i = 0; i < N * N; i++) {
    g.save();
    g.translate((i % N) * C, Math.floor(i / N) * C);
    g.beginPath();
    g.rect(6, 6, C - 12, C - 12);
    g.clip();
    g.fillStyle = '#fff';
    g.strokeStyle = '#fff';
    if (i < 24) textBlock(i);
    else if (i < 40) glyph(i - 24);
    else if (i < 52) mark(i - 40);
    else code(i - 52);
    g.restore();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}
