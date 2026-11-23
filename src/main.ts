import '@fontsource-variable/bricolage-grotesque/standard.css';
import '@fontsource-variable/martian-mono/standard.css';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/hero.css';
import './styles/scenes.css';
import './styles/cinema.css';

import gsap from 'gsap';
import { Experience } from './gl/experience';
import { Labels } from './ui/labels';
import { fitWordmark, startClock, startGrain } from './ui/hud';
import { renderScenes } from './ui/scenes';
import { applyPalette, pickPalette } from './palette';
import { createShot } from './scroll/shot';
import { direct } from './scroll/director';

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#gl')!;
  const params = new URLSearchParams(location.search);

  // Testing aids:
  //   ?at=3.2     hold the film at that many screens of scroll
  //   ?flood=0.6  hold a reveal amount on the hero
  //   ?still      stop the reveal drifting by itself
  //   ?c=red|pink|emerald  compare the accent colour
  const testAt = params.has('at') ? Number(params.get('at')) : null;
  const held = params.get('flood');

  const palette = pickPalette(params);
  applyPalette(palette);
  renderScenes(document.querySelector<HTMLElement>('.scenes')!);
  startClock(document.querySelector<HTMLElement>('[data-clock]')!);
  startGrain(document.querySelector<HTMLElement>('.grain')!);
  if (matchMedia('(pointer: coarse)').matches) {
    document.querySelector<HTMLElement>('[data-hint]')!.textContent = 'Drag across the portrait · scroll';
  }
  if (history.scrollRestoration) history.scrollRestoration = 'manual';
  if (testAt === null) window.scrollTo(0, 0);

  const shot = createShot();
  const exp = await Experience.create(canvas, palette, shot);
  const labels = new Labels(document.querySelector<HTMLElement>('.labels')!, exp);

  exp.onLayout = (l) => {
    fitWordmark(l);
    labels.layout(l);
  };
  // annotations belong to the hero only
  exp.onFrame = (_t, dt) => labels.update(dt, shot.flood < 0.02 && shot.invert < 0.5);
  exp.resize();
  // the wordmark is measured in its own font, so fit again once fonts are in
  await document.fonts.ready;
  performance.mark('ng:fonts');
  exp.resize();
  // from here the water can bend the wordmark as well as the grid
  if (exp.attachWordmark(document.querySelector<HTMLElement>('.wm-l')!, document.querySelector<HTMLElement>('.wm-r')!)) {
    document.documentElement.classList.add('gl-wordmark');
    gsap.to(exp, { wordAlpha: 1, duration: 1.2, delay: 0.3, ease: 'power2.out' });
  }

  direct(shot, testAt);
  if (params.has('still')) exp.setWander(false);

  const shutters = gsap.utils.toArray<HTMLElement>('.shutter');
  if (held !== null || testAt !== null) {
    exp.intro = held !== null ? Number(held) : 0;
    shutters.forEach((el) => el.remove());
  } else {
    // Opening: the shutters part on a head built from panels, then the
    // photograph closes over it.
    exp.intro = 1;
    gsap.to('.shutter--t', { yPercent: -101, duration: 1.5, delay: 0.25, ease: 'expo.inOut' });
    gsap.to('.shutter--b', { yPercent: 101, duration: 1.5, delay: 0.25, ease: 'expo.inOut', onComplete: () => shutters.forEach((el) => el.remove()) });
    gsap.to(exp, { intro: 0, duration: 2.2, delay: 1.35, ease: 'power2.inOut' });
  }

  exp.start();
  performance.mark('ng:start'); // start-up stages are in performance.getEntriesByType('mark')
  requestAnimationFrame(() => document.documentElement.classList.add('is-ready'));
}

boot().catch((err) => {
  console.error(err);
  document.querySelectorAll('.shutter').forEach((el) => el.remove());
  document.documentElement.classList.add('is-ready', 'no-gl');
});
