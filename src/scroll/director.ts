import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { PROJECTS, SCENES } from '../content';
import type { Shot } from './shot';

gsap.registerPlugin(ScrollTrigger);

/** Length of the film, in screens of scroll. The .track element is this + 1 tall. */
export const SCREENS = 7.4;
const RUNTIME_SECONDS = 96; // what the slate's timecode counts up to
const FPS = 24;

const GOTO: Record<string, number> = { top: 0, work: 2.75, about: 5.95, contact: SCREENS };

/**
 * Directs the page. One timeline, scrubbed by scroll, moves the shot (camera,
 * head, panels, light) and the words. Times below are in screens of scroll.
 *
 * @param testAt  hold the film at this position (screens) for checking a frame
 */
export function direct(shot: Shot, testAt: number | null): void {
  const root = document.documentElement;
  root.style.setProperty('--screens', String(SCREENS));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const smooth = !reduce && testAt === null;

  let lenis: Lenis | null = null;
  if (smooth) {
    lenis = new Lenis({ lerp: 0.085 });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((time) => lenis!.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);
  }

  const tl = gsap.timeline({ defaults: { ease: 'none' } });
  const away = () => window.innerWidth * 0.66;

  // Words start out of sight; each row gets its own tween so nothing depends on
  // how a staggered tween renders before it starts.
  gsap.set('.line__in', { yPercent: 125 });
  gsap.set('.rise', { y: 34, opacity: 0 });
  const lines = (key: string, inAt: number, outAt: number) => {
    gsap.utils.toArray<HTMLElement>(`[data-line="${key}"] .line__in`).forEach((row, i) => {
      tl.to(row, { yPercent: 0, duration: 0.3, ease: 'power3.out' }, inAt + i * 0.08);
      tl.to(row, { yPercent: -125, duration: 0.22, ease: 'power2.in' }, outAt + i * 0.05);
    });
  };
  const scene = (sel: string, inAt: number, outAt: number | null) => {
    tl.to(sel, { autoAlpha: 1, duration: 0.12 }, inAt);
    gsap.utils.toArray<HTMLElement>(`${sel} .rise`).forEach((el, i) => {
      tl.to(el, { y: 0, opacity: 1, duration: 0.32, ease: 'power3.out' }, inAt + i * 0.07);
    });
    if (outAt !== null) tl.to(sel, { autoAlpha: 0, duration: 0.14 }, outAt);
  };

  // ---- 01 → 02: the wordmark parts like curtains, the panels take the head, the lights go down
  tl.to('.wm-l', { x: () => -away(), duration: 0.62, ease: 'power2.in' }, 0);
  tl.to('.wm-r', { x: () => away(), duration: 0.62, ease: 'power2.in' }, 0);
  tl.to('.hero-copy', { autoAlpha: 0, duration: 0.2 }, 0.02);
  tl.to(shot, { flood: 1, duration: 0.62 }, 0.08);
  tl.to(shot, { night: 1, duration: 0.6, ease: 'power1.inOut' }, 0.26); // iris opens
  tl.to(shot, { bars: 1, duration: 0.3, ease: 'power2.out' }, 0.74); // then the letterbox
  tl.to(shot, { dolly: 0.84, duration: 1.15, ease: 'power1.inOut' }, 0); // slow push in
  tl.to(shot, { turnY: -0.4, turnX: 0.05, duration: 0.9, ease: 'sine.inOut' }, 0.4);
  tl.to(shot, { core: 1, duration: 0.5 }, 0.9);
  lines('a', 0.72, 1.36);

  // ---- 02: unbuild. Panels leave the head; the camera pulls back to take it in
  tl.to(shot, { detach: 1, duration: 1.1, ease: 'power1.inOut' }, 1.2);
  tl.to(shot, { dolly: 1.28, duration: 1.15, ease: 'power2.inOut' }, 1.2);
  tl.to(shot, { turnY: 0.3, turnX: 0, duration: 1.15, ease: 'sine.inOut' }, 1.25);
  lines('b', 1.68, 2.32);

  // ---- 03: work. The head moves aside; five cards come round one at a time
  tl.to(shot, { panX: -0.74, turnY: 0.44, duration: 0.5, ease: 'power2.inOut' }, 2.25);
  tl.to(shot, { cards: 1, duration: 0.5, ease: 'power2.out' }, 2.32);
  tl.to('.scene--work', { autoAlpha: 1, duration: 0.14 }, 2.5);
  for (let i = 1; i < PROJECTS.length; i++) {
    tl.to(shot, { ring: i, duration: 0.26, ease: 'power2.inOut' }, 2.9 + (i - 1) * 0.56);
  }
  tl.to('.scene--work', { autoAlpha: 0, duration: 0.14 }, 5.04);
  tl.to(shot, { cards: 0, duration: 0.34, ease: 'power2.in' }, 4.98);

  // ---- 04: grid. Lights up; the loose panels land as a flat mosaic of the portrait
  tl.to(shot, { grid: 1, duration: 0.78, ease: 'power1.inOut' }, 5.12);
  tl.to(shot, { bars: 0, duration: 0.26, ease: 'power2.in' }, 5.12);
  tl.to(shot, { night: 0, duration: 0.6, ease: 'power1.inOut' }, 5.24); // iris closes
  tl.to(shot, { core: 0, duration: 0.3 }, 5.2);
  tl.to(shot, { panX: 0.62, dolly: 1.1, turnY: 0, turnX: 0, duration: 0.75, ease: 'power2.inOut' }, 5.12);
  tl.set(shot, { detach: 0 }, 5.95); // unseen under the mosaic; readies the rebuild
  scene('.scene--about', 5.62, 6.42);

  // ---- 05: contact. The mosaic rises back into the head; the wordmark returns
  tl.set(shot, { invert: 1 }, 6.44);
  tl.to(shot, { grid: 0, duration: 0.7, ease: 'power1.inOut' }, 6.45);
  tl.to(shot, { panX: 0, dolly: 1, duration: 0.7, ease: 'power2.inOut' }, 6.45);
  tl.to('.wm-l', { x: 0, duration: 0.5, ease: 'power3.out' }, 6.78);
  tl.to('.wm-r', { x: 0, duration: 0.5, ease: 'power3.out' }, 6.78);
  scene('.scene--contact', 6.96, null);
  tl.set({}, {}, SCREENS);

  // ---- the slate, the work titles and the page's light follow the film
  const sceneNo = document.querySelector<HTMLElement>('[data-scene-no]')!;
  const sceneName = document.querySelector<HTMLElement>('[data-scene-name]')!;
  const timecode = document.querySelector<HTMLElement>('[data-tc]')!;
  const workNo = document.querySelector<HTMLElement>('[data-work-no]')!;
  const items = Array.from(document.querySelectorAll<HTMLElement>('.work__item'));
  const two = (n: number) => String(n).padStart(2, '0');
  let lastScene = -1;
  let lastWork = -1;
  let lastTc = '';
  let lastNight = -1;
  let lastBars = -1;

  const follow = () => {
    const pos = tl.time();
    let si = 0;
    for (let i = 0; i < SCENES.length; i++) if (pos >= SCENES[i].at) si = i;
    if (si !== lastScene) {
      lastScene = si;
      sceneNo.textContent = SCENES[si].no;
      sceneName.textContent = SCENES[si].name;
    }
    const frames = Math.round((pos / SCREENS) * RUNTIME_SECONDS * FPS);
    const tc = `00:${two(Math.floor(frames / FPS / 60))}:${two(Math.floor(frames / FPS) % 60)}:${two(frames % FPS)}`;
    if (tc !== lastTc) {
      lastTc = tc;
      timecode.textContent = tc;
      root.style.setProperty('--play', (pos / SCREENS).toFixed(4));
    }
    const wi = Math.min(items.length - 1, Math.max(0, Math.round(shot.ring)));
    if (wi !== lastWork) {
      lastWork = wi;
      workNo.textContent = two(wi + 1);
      items.forEach((el, i) => {
        el.classList.toggle('is-active', i === wi);
        el.classList.toggle('is-past', i < wi);
      });
    }
    if (Math.abs(shot.night - lastNight) > 0.002) {
      lastNight = shot.night;
      root.style.setProperty('--night', shot.night.toFixed(3));
    }
    if (Math.abs(shot.bars - lastBars) > 0.002) {
      lastBars = shot.bars;
      root.style.setProperty('--bars', shot.bars.toFixed(3));
    }
  };
  gsap.ticker.add(follow);

  ScrollTrigger.create({
    trigger: '.track',
    start: 'top top',
    end: 'bottom bottom',
    scrub: smooth ? 0.7 : true,
    animation: tl,
    invalidateOnRefresh: true,
  });

  // ---- navigation
  const goTo = (screens: number) => {
    const y = screens * window.innerHeight;
    if (lenis) lenis.scrollTo(y, { duration: 2.4, easing: (t) => 1 - Math.pow(1 - t, 4) });
    else window.scrollTo(0, y);
  };
  document.querySelectorAll<HTMLElement>('[data-goto]').forEach((el) => {
    el.addEventListener('click', (e) => {
      const target = GOTO[el.dataset.goto ?? ''];
      if (target === undefined) return;
      e.preventDefault();
      goTo(target);
    });
  });

  if (testAt !== null) {
    window.scrollTo(0, testAt * window.innerHeight);
    ScrollTrigger.update();
  }
}
