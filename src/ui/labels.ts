import * as THREE from 'three';
import { LABELS, type LabelDef } from '../content';
import type { Experience, Layout } from '../gl/experience';

const SVG = 'http://www.w3.org/2000/svg';

interface Item {
  def: LabelDef;
  anchor: THREE.Vector3;
  el: HTMLElement;
  path: SVGPathElement;
  dot: SVGCircleElement;
  energy: number;
  lx: number;
  ly: number;
}

/**
 * Annotation lines from points on the head out to short labels. Each one
 * draws itself when the reveal passes near its point and fades after.
 */
export class Labels {
  private items: Item[] = [];
  private radius = 100;
  private screen = { x: 0, y: 0 };
  private root: HTMLElement;
  private shown = true;

  constructor(root: HTMLElement, private exp: Experience) {
    this.root = root;
    const svg = document.createElementNS(SVG, 'svg');
    svg.classList.add('leaders');
    svg.setAttribute('aria-hidden', 'true');
    root.append(svg);

    for (const def of LABELS) {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('pathLength', '1');
      const dot = document.createElementNS(SVG, 'circle');
      dot.setAttribute('r', '3');
      svg.append(path, dot);

      const el = document.createElement('div');
      el.className = `label label--${def.side}`;
      el.innerHTML = `<span class="label__id">${def.id}</span><span class="label__title">${def.title}</span><span class="label__sub">${def.sub}</span>`;
      root.append(el);

      this.items.push({ def, anchor: exp.relief.point(def.u, def.v), el, path, dot, energy: 0, lx: 0, ly: 0 });
    }
  }

  layout(l: Layout): void {
    this.radius = 0.15 * l.imgH;
    for (const it of this.items) {
      const reach = l.headHalf * 1.62;
      it.lx = it.def.side === 'l' ? l.headCx - reach : l.headCx + reach;
      it.ly = l.imgTop + it.def.y * l.imgH;
      it.el.style.transform = `translate(${it.lx.toFixed(1)}px, ${it.ly.toFixed(1)}px)`;
    }
  }

  update(dt: number, enabled = true): void {
    // Away from the hero, once every label has faded, take the layer out: its
    // blend mode costs a full-screen pass over the 3D canvas.
    const idle = !enabled && this.items.every((it) => it.energy === 0);
    if (idle === this.shown) {
      this.shown = !idle;
      this.root.style.display = idle ? 'none' : '';
    }
    if (idle) return;

    const a = this.exp.activePoint;
    const flooded = this.exp.flood > 0.55;
    for (const it of this.items) {
      this.exp.project(it.anchor, this.screen);
      const { x: ax, y: ay } = this.screen;
      const near = enabled && (flooded || Math.hypot(ax - a.x, ay - a.y) < this.radius);
      it.energy = Math.max(0, Math.min(1, it.energy + (near ? dt * 3.2 : -dt * (enabled ? 0.75 : 4))));
      const e = it.energy * it.energy * (3 - 2 * it.energy);

      const drop = Math.abs(ay - it.ly) * 0.7;
      const ex = it.def.side === 'l' ? Math.max(it.lx + 10, ax - drop) : Math.min(it.lx - 10, ax + drop);
      it.path.setAttribute('d', `M${ax.toFixed(1)} ${ay.toFixed(1)}L${ex.toFixed(1)} ${it.ly.toFixed(1)}L${it.lx.toFixed(1)} ${it.ly.toFixed(1)}`);
      it.path.style.strokeDashoffset = String(1 - e);
      it.path.style.opacity = e > 0.01 ? '1' : '0';
      it.dot.setAttribute('cx', ax.toFixed(1));
      it.dot.setAttribute('cy', ay.toFixed(1));
      it.dot.style.opacity = String(Math.min(1, e * 3));
      const shown = Math.max(0, Math.min(1, (e - 0.55) / 0.35));
      it.el.style.opacity = String(shown);
      it.el.style.setProperty('--shift', `${((1 - shown) * (it.def.side === 'l' ? 8 : -8)).toFixed(1)}px`);
    }
  }
}
