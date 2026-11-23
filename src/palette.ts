/**
 * Colour. One light ground, ink for type, and two colours:
 *   deep   — the main colour (button, patches of panels, emphasis on the ground)
 *   accent — small marks only (a handful of panels, the logo's centre cell, hovers)
 *
 * The ground, ink and deep green are fixed. The accent can be compared in the
 * browser with ?c=red | pink | emerald.
 */
export interface Palette {
  ground: string;
  ink: string;
  deep: string;
  accent: string;
}

const BASE = {
  ground: '#E6E8E1', // limestone: off-white, slightly cool, never cream
  ink: '#0E1411',
  deep: '#2E6F58', // patina green
};

export const PALETTES: Record<string, Palette> = {
  red: { ...BASE, accent: '#E03A2F' }, // signal red, as survey marks
  pink: { ...BASE, accent: '#FF4F9A' },
  emerald: { ...BASE, accent: '#17B26A' },
};

export function pickPalette(params: URLSearchParams): Palette {
  return PALETTES[params.get('c') ?? ''] ?? PALETTES.red;
}

export function applyPalette(p: Palette): void {
  const s = document.documentElement.style;
  s.setProperty('--ground', p.ground);
  s.setProperty('--ink', p.ink);
  s.setProperty('--deep', p.deep);
  s.setProperty('--accent', p.accent);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p.ground);
}

/** '#RRGGBB' to 0..1 components, as authored (the shaders work in display colour). */
export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
