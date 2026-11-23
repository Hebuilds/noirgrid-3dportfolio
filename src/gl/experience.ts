import * as THREE from 'three';
import { Fluid } from './fluid';
import { Relief, type HeadMeta } from './relief';
import { createSharedUniforms, type SharedUniforms } from './shared';
import { createPortrait } from './portrait';
import { createCore, type Core } from './core';
import { buildPanelGrid, createPanels, type PanelGrid, type Panels } from './panels';
import { buildAtlas } from './atlas';
import { createShadow, type Shadow } from './shadow';
import { Cards } from './cards';
import { createGround, placeWord, type Ground } from './ground';
import { drawWord, type WordTexture } from './wordmark';
import type { Palette } from '../palette';
import type { Shot } from '../scroll/shot';

/** Where the head sits on screen, in CSS pixels. The page lays itself out from this. */
export interface Layout {
  vw: number;
  vh: number;
  headCx: number;
  headHalf: number;
  headTop: number;
  eyeY: number;
  imgTop: number;
  imgH: number;
}

const FOV = 24;
const HEAD_FRACTION = 0.86; // photo height as a share of the viewport height
const HEAD_WIDTH_IN_PHOTO = 0.39;
const Z_MID = 0.3;
const PIVOT = new THREE.Vector3(0, 0.05, 0.05);
const HEAD_CENTER = new THREE.Vector3(0, 0.12, 0.2); // what the loose panels and cards circle
const IDLE_AFTER = 2.4; // seconds of stillness before the reveal wanders by itself

export class Experience {
  readonly renderer: THREE.WebGLRenderer;
  readonly relief: Relief;
  readonly shared: SharedUniforms;
  layout!: Layout;
  /** Opening only: 1 = arrive built from panels, tweened to 0. */
  intro = 0;
  /** The point currently feeding the reveal, in CSS pixels. */
  readonly activePoint = { x: 0, y: 0 };
  onLayout?: (layout: Layout) => void;
  onFrame?: (time: number, dt: number) => void;

  private shot: Shot;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
  private rig = new THREE.Group();
  private pivot = new THREE.Group();
  private content = new THREE.Group();
  private fluid: Fluid;
  private shadow: Shadow;
  private core: Core;
  private panels: Panels;
  private cards: Cards;
  private ground: Ground;
  private palette: Palette;
  private words: { el: HTMLElement; tex: WordTexture }[] = [];
  /** 0 … 1: how present the wordmark is (the page fades it in at the start) */
  wordAlpha = 0;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private skinMesh: THREE.Mesh;
  private baseDist = 5;
  private baseRig = new THREE.Vector3();
  private visible = 2;
  private panScale = 1;
  private look = { x: 0, y: 0 };
  private pointer = { x: 0.5, y: 0.5, has: false, lastMove: -1e9 };
  private splatX = 0.5;
  private splatY = 0.5;
  private wasIdle = true;
  private last = 0;
  private running = false;
  private wander = true;
  private dprCap = 2;
  private slowFrames = 0;
  private fluidAspect = 0;
  private tmp = new THREE.Vector3();

  static async create(canvas: HTMLCanvasElement, palette: Palette, shot: Shot): Promise<Experience> {
    const base = import.meta.env.BASE_URL;
    const loader = new THREE.TextureLoader();
    const [meta, depthBuf, panelBuf, map, shadow] = await Promise.all([
      fetch(`${base}head/head.json`).then((r) => r.json() as Promise<HeadMeta>),
      fetch(`${base}head/depth.bin`).then((r) => r.arrayBuffer()),
      fetch(`${base}head/panels.bin`).then((r) => r.arrayBuffer()),
      loader.loadAsync(`${base}head/portrait.webp`),
      loader.loadAsync(`${base}head/shadow.webp`),
    ]);
    performance.mark('ng:loaded');
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    const atlas = await buildAtlas(renderer.capabilities.getMaxAnisotropy());
    performance.mark('ng:atlas');
    const exp = new Experience(renderer, palette, shot, meta, depthBuf, new Float32Array(panelBuf), map, shadow, atlas);
    performance.mark('ng:built');
    return exp;
  }

  private constructor(
    renderer: THREE.WebGLRenderer,
    palette: Palette,
    shot: Shot,
    meta: HeadMeta,
    depthBuf: ArrayBuffer,
    panelData: Float32Array,
    map: THREE.Texture,
    shadow: THREE.Texture,
    atlas: THREE.Texture,
  ) {
    this.renderer = renderer;
    this.shot = shot;
    this.palette = palette;
    renderer.setClearColor(0x000000, 0);

    // The photo is shown as authored: no colour-space decode, premultiplied so
    // the soft hair edge filters cleanly.
    map.colorSpace = THREE.NoColorSpace;
    map.premultiplyAlpha = true;
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    map.needsUpdate = true;
    shadow.colorSpace = THREE.NoColorSpace;

    this.relief = new Relief(depthBuf, meta);
    const image = map.image as HTMLImageElement;
    this.relief.setSilhouette(...readAlpha(image, 256, Math.round(256 / meta.aspect)));
    const grid: PanelGrid = buildPanelGrid(image, panelData, meta.stride, meta.aspect);

    this.shared = createSharedUniforms(palette);
    this.shared.uFloodOrigin.value.set((meta.nose[0] - 0.5) * 2 * meta.aspect, (0.5 - meta.nose[1]) * 2);
    this.fluid = new Fluid(renderer);
    this.ground = createGround(this.shared);
    this.scene.add(this.ground.mesh);

    const coarse = matchMedia('(pointer: coarse)').matches;
    const skin = this.relief.geometry(coarse ? 200 : 320);
    const solid = this.relief.geometry(coarse ? 140 : 200, true);
    this.shadow = createShadow(shadow, meta.aspect, this.shared);
    this.core = createCore(solid, map, this.shared);
    this.panels = createPanels(panelData, meta.stride, atlas, map, meta.aspect, grid, HEAD_CENTER, this.shared);
    this.cards = new Cards(palette, renderer.capabilities.getMaxAnisotropy());
    this.cards.group.position.copy(HEAD_CENTER).add(new THREE.Vector3(0, 0.16, 0));
    this.skinMesh = createPortrait(skin, map, this.shared);
    this.content.add(this.shadow.mesh, this.core.group, this.skinMesh, this.panels.mesh);

    this.pivot.position.copy(PIVOT);
    this.content.position.copy(PIVOT).multiplyScalar(-1);
    this.pivot.add(this.content);
    this.rig.add(this.pivot, this.cards.group);
    this.scene.add(this.rig);

    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    window.addEventListener('pointerdown', this.onPointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => (this.pointer.has = false));
    window.addEventListener('blur', () => (this.pointer.has = false));
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** 0 = photograph, 1 = fully rebuilt in panels (as currently drawn). */
  get flood(): number {
    return this.shared.uFlood.value;
  }

  /**
   * Hand the wordmark to the 3D layer so the water can bend it. Call once the
   * fonts are in. The two elements stay in the page for layout and for screen
   * readers; if the canvas cannot draw them to match, they stay visible and
   * only the grid ripples.
   */
  attachWordmark(left: HTMLElement, right: HTMLElement): boolean {
    const aniso = this.renderer.capabilities.getMaxAnisotropy();
    const l = drawWord(left.textContent ?? '', 'solid', this.palette.ink, aniso);
    const r = drawWord(right.textContent ?? '', 'outline', this.palette.ink, aniso);
    if (!l || !r) return false;
    // the canvas drawing must have the shape of the DOM word it stands in for
    for (const [el, tex] of [[left, l], [right, r]] as const) {
      const box = el.getBoundingClientRect();
      const ratio = box.width / box.height / (tex.boxW / tex.boxH);
      if (!(ratio > 0.96 && ratio < 1.04)) return false;
    }
    this.words = [{ el: left, tex: l }, { el: right, tex: r }];
    this.ground.uniforms.uWordL.value = l.texture;
    this.ground.uniforms.uWordR.value = r.texture;
    return true;
  }

  /** Stop or allow the reveal drifting by itself when the pointer is still. */
  setWander(on: boolean): void {
    this.wander = on;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now() / 1000;
    requestAnimationFrame(this.frame);
  }

  /** Head-space point to CSS pixels, following the head's current turn. */
  project(local: THREE.Vector3, out: { x: number; y: number }): void {
    this.tmp.copy(local);
    this.content.localToWorld(this.tmp).project(this.camera);
    out.x = (this.tmp.x * 0.5 + 0.5) * this.layout.vw;
    out.y = (1 - (this.tmp.y * 0.5 + 0.5)) * this.layout.vh;
  }

  resize(): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(vw, vh, false);
    this.renderer.getDrawingBufferSize(this.shared.uRes.value);
    if (Math.abs(vw / vh - this.fluidAspect) > 0.001) {
      this.fluidAspect = vw / vh;
      this.fluid.resize(this.fluidAspect);
    }

    const aspect = this.relief.meta.aspect;
    // Narrow screens: shrink until the head itself fits the width.
    const fraction = Math.min(HEAD_FRACTION, (0.8 * vw) / (HEAD_WIDTH_IN_PHOTO * aspect * vh));
    this.visible = 2 / fraction;
    this.baseDist = this.visible / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    // sideways moves need room: none on a phone, all of it on a wide screen
    this.panScale = Math.min(1, Math.max(0, (vw / vh - 0.75) / 0.85));
    this.camera.aspect = vw / vh;
    this.camera.position.set(0, 0, this.baseDist);
    this.camera.rotation.set(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    // Sit the photo's cut-off bottom edge just below the viewport.
    this.baseRig.set(0, -(this.visible / 2 - 1) - 0.035 * this.visible, -Z_MID);

    // The page measures the hero framing, whatever the scroll position is.
    const at = (u: number, v: number) => {
      const p = this.relief.point(u, v, this.tmp).add(this.baseRig).project(this.camera);
      return { x: (p.x * 0.5 + 0.5) * vw, y: (1 - (p.y * 0.5 + 0.5)) * vh };
    };
    const earL = at(0.3, 0.47);
    const earR = at(0.695, 0.47);
    const top = at(0.5, 0.005);
    const bottom = at(0.5, 0.995);
    const eye = at(0.497, 0.43);
    this.layout = {
      vw,
      vh,
      headCx: (earL.x + earR.x) / 2,
      headHalf: (earR.x - earL.x) / 2,
      headTop: top.y,
      eyeY: eye.y,
      imgTop: top.y,
      imgH: bottom.y - top.y,
    };
    this.onLayout?.(this.layout);
  }

  /**
   * If frames stay slow (integrated graphics, very large windows), render at a
   * lower pixel density. Long gaps are a throttled or hidden tab, not slowness.
   */
  private watchFrameTime(raw: number): void {
    if (raw > 0.1) return;
    this.slowFrames = raw > 0.026 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 2);
    const current = Math.min(window.devicePixelRatio || 1, this.dprCap);
    if (this.slowFrames > 90 && current > 1) {
      this.dprCap = Math.max(1, current - 0.25);
      this.slowFrames = 0;
      this.resize();
    }
  }

  private onPointerMove = (e: PointerEvent): void => {
    this.pointer.x = e.clientX / window.innerWidth;
    this.pointer.y = 1 - e.clientY / window.innerHeight;
    this.pointer.has = true;
    this.pointer.lastMove = performance.now() / 1000;
  };

  private frame = (now: number): void => {
    const t = now / 1000;
    const raw = t - this.last;
    const dt = Math.min(0.05, Math.max(0.001, raw));
    this.last = t;
    this.watchFrameTime(raw);
    const { vw, vh } = this.layout;
    const p = this.pointer;
    const s = this.shot;
    const idle = !p.has || t - p.lastMove > IDLE_AFTER;

    // --- feed the reveal ---
    let x = p.x;
    let y = p.y;
    let radius = 0.088;
    let amount = 1;
    let feeding = true;
    if (idle) {
      // drift slowly over the face so the effect is found without a pointer:
      // at the top (uncovering panels) and at the end (uncovering the photograph)
      const l = this.layout;
      x = l.headCx / vw + ((0.11 * l.imgH) / vw) * Math.sin(t * 0.83);
      y = 1 - (l.eyeY + 0.09 * l.imgH) / vh + ((0.19 * l.imgH) / vh) * Math.sin(t * 0.57 + 1.3);
      radius = 0.07;
      amount = 0.9;
      feeding = this.wander && !this.calm && (s.flood < 0.02 || s.invert > 0.5) && s.grid < 0.02;
    }
    if (idle !== this.wasIdle) {
      this.splatX = x;
      this.splatY = y;
      this.wasIdle = idle;
    }
    const dx = x - this.splatX;
    const dy = y - this.splatY;
    const dist = Math.hypot(dx * (vw / vh), dy);
    if (feeding) {
      if (dist > 1e-5) {
        const steps = Math.min(6, Math.ceil(dist / 0.03));
        const clampV = (v: number) => Math.max(-3, Math.min(3, v));
        const vx = clampV((dx / dt) * 0.3);
        const vy = clampV((dy / dt) * 0.3);
        for (let k = 1; k <= steps; k++) {
          this.fluid.splat(this.splatX + (dx * k) / steps, this.splatY + (dy * k) / steps, vx, vy, radius, amount);
        }
      } else if (!idle) {
        this.fluid.splat(x, y, 0, 0, radius * 0.8, 0.72); // hold the spot under a resting pointer
      }
    }
    this.splatX = x;
    this.splatY = y;
    this.activePoint.x = feeding ? x * vw : -9999;
    this.activePoint.y = feeding ? (1 - y) * vh : -9999;

    this.fluid.step(dt);
    const u = this.shared;
    u.uMask.value = this.fluid.texture;
    u.uTime.value = t;
    u.uFlood.value = Math.max(s.flood, this.intro);
    u.uInvert.value = s.invert;

    // --- the ground, seen through the same water ---
    const gu = this.ground.uniforms;
    gu.uVel.value = this.fluid.velocityTexture;
    gu.uSim.value.set(...this.fluid.simSize);
    gu.uView.value.set(vw, vh);
    gu.uNight.value = s.night;
    gu.uWords.value = this.words.length ? this.wordAlpha : 0;
    if (this.words.length && this.wordAlpha > 0.001) {
      placeWord(this.words[0].el.getBoundingClientRect(), this.words[0].tex, gu.uRectL.value);
      placeWord(this.words[1].el.getBoundingClientRect(), this.words[1].tex, gu.uRectR.value);
    }

    // --- what the timeline is directing ---
    this.panels.detach.value = s.detach;
    this.panels.grid.value = s.grid;
    this.panels.clear.value = s.cards;
    this.core.glow.value = s.core;
    // as the panels lie flat into the mosaic, the solid flattens under them
    this.core.group.scale.z = Math.max(0.02, 1 - s.grid);
    this.shadow.strength.value = 0.3 * (1 - s.night) * (1 - s.detach);
    // skip what cannot be seen: the photograph while the head is all panels, the shadow in the dark
    this.skinMesh.visible = u.uFlood.value < 0.999 || s.invert > 0.5;
    this.shadow.mesh.visible = this.shadow.strength.value > 0.004;
    this.cards.update(s.cards, s.ring, t, this.panScale);

    // --- camera: dolly from the timeline, plus a little hand-held drift in the dark act ---
    const drift = this.calm ? 0 : s.bars;
    this.camera.position.set(Math.sin(t * 0.31) * 0.022 * drift, Math.sin(t * 0.23 + 1.7) * 0.015 * drift, this.baseDist * s.dolly);
    this.camera.rotation.z = Math.sin(t * 0.17) * 0.0035 * drift;
    // with no room to move the head aside (a phone), it moves up to make room for the project card
    const lift = s.cards * (1 - this.panScale) * 0.6;
    this.rig.position.set(this.baseRig.x + s.panX * this.panScale, this.baseRig.y + s.panY + lift, this.baseRig.z);

    // --- the head follows the pointer a few degrees, on top of any directed turn ---
    const ty = idle ? 0.05 * Math.sin(t * 0.4) : (p.x - 0.5) * 2 * 0.13;
    const tx = idle ? 0.018 * Math.sin(t * 0.31) : -(p.y - 0.5) * 2 * 0.07;
    const k = 1 - Math.exp(-dt * 4);
    this.look.y += (ty - this.look.y) * k;
    this.look.x += (tx - this.look.x) * k;
    // the flat mosaic should not swing with the pointer
    const loose = 1 - s.grid * 0.8;
    this.pivot.rotation.y = this.look.y * loose + s.turnY;
    this.pivot.rotation.x = this.look.x * loose + s.turnX;
    this.cards.group.rotation.y = this.look.y * 0.5;

    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
    this.onFrame?.(t, dt);
    if (this.running) requestAnimationFrame(this.frame);
  };
}

/** The image's alpha channel at a small size, as 0..1 values. */
function readAlpha(image: CanvasImageSource, w: number, h: number): [Float32Array, number, number] {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4 + 3] / 255;
  return [out, w, h];
}
