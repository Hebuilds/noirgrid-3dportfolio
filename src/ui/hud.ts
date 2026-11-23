import { SITE } from '../content';
import type { Layout } from '../gl/experience';

/** Live local time in Kigali, in the status card. */
export function startClock(el: HTMLElement): void {
  const fmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: SITE.timeZone });
  const tick = () => (el.textContent = `${fmt.format(new Date())} CAT`);
  tick();
  setInterval(tick, 15_000);
}

/** Film grain: a small tile of random light and dark specks, shifted a few times a second in CSS. */
export function startGrain(el: HTMLElement): void {
  const size = 160;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random();
    const light = v > 0.5 ? 255 : 0;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = light;
    img.data[i + 3] = Math.abs(v - 0.5) * 2 * 30; // most specks are faint
  }
  g.putImageData(img, 0, 0);
  el.style.backgroundImage = `url(${cv.toDataURL()})`;
}

/**
 * Sizes and places the split wordmark around the head: NOIR ends just short
 * of the hair on the left, GRID starts just clear of it on the right. (Ink
 * letters behind black hair would merge, so they do not overlap.)
 */
export function fitWordmark(l: Layout): void {
  const root = document.documentElement;
  const left = document.querySelector<HTMLElement>('.wm-l');
  const right = document.querySelector<HTMLElement>('.wm-r');
  if (!left || !right) return;

  const pad = Math.max(16, Math.min(36, l.vw * 0.022));
  const tuck = -l.headHalf * 0.17;
  const avail = l.headCx - l.headHalf + tuck - pad;

  // measure both words at a known size
  root.style.setProperty('--wm-size', '100px');
  const wl = left.getBoundingClientRect().width;
  const wr = right.getBoundingClientRect().width;
  const narrow = avail < 150;
  root.classList.toggle('is-narrow', narrow);

  let size: number;
  if (narrow) {
    // one line, above the head
    size = Math.min(((l.vw - pad * 2) / (wl + wr)) * 100 * 0.98, l.vh * 0.2);
  } else {
    size = Math.min((avail / Math.max(wl, wr)) * 100, l.vh * 0.44);
  }
  root.style.setProperty('--wm-size', `${size.toFixed(1)}px`);
  root.style.setProperty('--head-cx', `${l.headCx.toFixed(1)}px`);
  root.style.setProperty('--head-half', `${l.headHalf.toFixed(1)}px`);
  root.style.setProperty('--head-top', `${l.headTop.toFixed(1)}px`);
  root.style.setProperty('--eye-y', `${l.eyeY.toFixed(1)}px`);
  root.style.setProperty('--tuck', `${tuck.toFixed(1)}px`);
}
