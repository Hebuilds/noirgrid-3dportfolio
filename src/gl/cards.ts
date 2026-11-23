import * as THREE from 'three';
import { PROJECTS, type Project } from '../content';
import type { Palette } from '../palette';

const W = 1.6;
const H = 1.0;
const RADIUS = 1.5;
const FRONT = 0.86; // where on the ring the active card sits (radians right of centre)
const CW = 960; // drawn card, texture pixels
const CH = 600;
const LOOP = 8; // seconds, the length of each drawn clip

type Draw = (g: CanvasRenderingContext2D, t: number) => void;

interface Card {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  texture: THREE.Texture;
  /** a drawn, moving stand-in (when the project has no screenshot or video yet) */
  ctx?: CanvasRenderingContext2D;
  draw?: Draw;
  video?: HTMLVideoElement;
  playing: boolean;
  since: number;
  lastDraw: number;
}

/**
 * The five project cards. They ride a ring around the head: scrolling turns
 * the ring so one card at a time comes to the front. The card in front plays:
 * a video if the project has one, otherwise a short drawn loop that restarts
 * each time the card comes round.
 */
export class Cards {
  readonly group = new THREE.Group();
  private cards: Card[] = [];

  constructor(palette: Palette, maxAnisotropy: number) {
    const geometry = new THREE.PlaneGeometry(W, H);
    const loader = new THREE.TextureLoader();
    const url = (p: string) => import.meta.env.BASE_URL + p.replace(/^\//, '');

    PROJECTS.forEach((project, i) => {
      const card: Partial<Card> = { playing: false, since: 0, lastDraw: -1 };
      if (project.video) {
        const video = document.createElement('video');
        video.src = url(project.video);
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = 'metadata';
        if (project.image) video.poster = url(project.image);
        card.video = video;
        card.texture = new THREE.VideoTexture(video);
      } else if (project.image) {
        card.texture = loader.load(url(project.image));
      } else {
        const cv = document.createElement('canvas');
        cv.width = CW;
        cv.height = CH;
        card.ctx = cv.getContext('2d')!;
        card.draw = standIn(project, i, palette);
        card.draw(card.ctx, 0);
        card.texture = new THREE.CanvasTexture(cv);
      }
      const tex = card.texture!;
      tex.colorSpace = THREE.NoColorSpace;
      tex.anisotropy = Math.min(8, maxAnisotropy);

      const material = new THREE.ShaderMaterial({
        uniforms: { uMap: { value: tex }, uFront: { value: 1 } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          uniform float uFront;
          varying vec2 vUv;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          void main() {
            // clipped top-right corner, the same cut as the buttons
            vec2 p = (vUv - 0.5) * vec2(${W.toFixed(1)}, ${H.toFixed(1)});
            float cut = ${(W / 2 + H / 2 - 0.11).toFixed(3)} - (p.x + p.y);
            if (cut < 0.0) discard;
            vec2 toEdge = vec2(${(W / 2).toFixed(2)}, ${(H / 2).toFixed(2)}) - abs(p);
            float edge = min(min(toEdge.x, toEdge.y), cut * 0.7071);
            float frame = 1.0 - step(0.008, edge);
            // away from the front a card is only its frame; the picture
            // develops in small squares as it comes round
            float cell = hash(floor(vUv * vec2(64.0, 40.0)));
            if (frame < 0.5 && cell > uFront * 1.25 - 0.1) discard;
            vec3 c = texture2D(uMap, vUv).rgb;
            c = mix(c, vec3(0.9, 0.91, 0.88), frame * 0.85);
            gl_FragColor = vec4(c, 1.0);
          }`,
      });
      card.mesh = new THREE.Mesh(geometry, material);
      card.mesh.frustumCulled = false;
      card.mesh.visible = false;
      this.cards.push(card as Card);
      this.group.add(card.mesh);
    });
  }

  /**
   * @param show   0 hidden … 1 presented
   * @param active which card is in front (fractional while the ring turns)
   * @param room   0 on a phone … 1 on a wide screen: how far aside the front card may sit
   */
  update(show: number, active: number, time: number, room: number): void {
    const n = this.cards.length;
    const step = (Math.PI * 2) / n;
    this.cards.forEach((card, i) => {
      const { mesh } = card;
      // 1 when this card is the one in front, falling to 0 a step away
      const near = Math.max(0, 1 - Math.abs(i - active));
      const front = near * near * (3 - 2 * near);
      const onStage = show > 0.001;
      this.play(card, onStage && front > 0.04, time);
      if (!onStage) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      const phi = (i - active) * step + FRONT * room;
      const bob = Math.sin(time * 0.6 + i * 1.7) * 0.025;
      // with no room at the side, the front card drops below the head instead
      const drop = (1 - room) * 0.74 * Math.max(0, Math.cos(phi));
      // cards that are not in front ride higher, clear of the words
      const rise = (1 - front) * 0.34 * room;
      mesh.position.set(Math.sin(phi) * RADIUS, 0.02 + bob + rise - Math.cos(phi) * 0.1 - drop, Math.cos(phi) * RADIUS * 0.9);
      // every card keeps its face to the camera, angled a little by where it is on the ring
      mesh.rotation.set(0, Math.sin(phi) * 0.42 - 0.3 * room, 0);
      // each card arrives a beat after the one before it
      const arrive = Math.min(1, Math.max(0, show * 1.6 - i * 0.15));
      const eased = arrive * arrive * (3 - 2 * arrive);
      mesh.scale.setScalar(eased * (0.42 + 0.73 * front) * (0.75 + 0.25 * room));
      mesh.material.uniforms.uFront.value = front;
    });
  }

  /** Run a card's clip while it is in front; rewind it when it comes round again. */
  private play(card: Card, on: boolean, time: number): void {
    if (on && !card.playing) {
      card.since = time;
      if (card.video) {
        card.video.currentTime = 0;
        void card.video.play().catch(() => undefined);
      }
    } else if (!on && card.playing) {
      card.video?.pause();
    }
    card.playing = on;
    if (on && card.draw && card.ctx && time - card.lastDraw > 1 / 30) {
      card.lastDraw = time;
      card.draw(card.ctx, time - card.since);
      card.texture.needsUpdate = true;
    }
  }
}

// ---------------------------------------------------------------------------
// Drawn stand-ins. One short looping clip per project, in place of the real
// screenshot or screen recording, and marked as a stand-in on the card.
// ---------------------------------------------------------------------------

const MONO = '"Martian Mono Variable", ui-monospace, monospace';
const TAU = Math.PI * 2;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

function standIn(project: Project, index: number, palette: Palette): Draw {
  const paper = '#F0F1EC';
  const graphite = '#2A2F2D';
  const { ink, deep, accent } = palette;
  const schemes = [
    { bg: paper, fg: ink },
    { bg: ink, fg: paper },
    { bg: deep, fg: paper },
    { bg: paper, fg: ink },
    { bg: graphite, fg: paper },
  ];
  const { bg, fg } = schemes[index % schemes.length];

  const scenes: Draw[] = [
    // 01 a flight: the route is flown again and again
    (g, t) => {
      g.strokeStyle = fg;
      g.lineWidth = 2;
      for (let i = 0; i < 10; i++) {
        // cloud streaks drifting past
        const speed = 20 + ((i * 7) % 23);
        const y = 96 + ((i * 53) % 300);
        const len = 36 + ((i * 37) % 90);
        const x = CW + 140 - ((t * speed + i * 173) % (CW + 320));
        g.globalAlpha = 0.14;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + len, y);
        g.stroke();
      }
      const P = [70, 372, 290, 70, 660, 70, 890, 300];
      const at = (u: number): [number, number] => {
        const v = 1 - u;
        return [
          v * v * v * P[0] + 3 * v * v * u * P[2] + 3 * v * u * u * P[4] + u * u * u * P[6],
          v * v * v * P[1] + 3 * v * v * u * P[3] + 3 * v * u * u * P[5] + u * u * u * P[7],
        ];
      };
      g.globalAlpha = 0.5;
      g.setLineDash([4, 13]);
      g.lineDashOffset = -t * 26;
      g.beginPath();
      g.moveTo(P[0], P[1]);
      g.bezierCurveTo(P[2], P[3], P[4], P[5], P[6], P[7]);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;

      const u = ease(((t % 6) / 6) * 1.12);
      g.lineWidth = 3;
      g.beginPath();
      for (let k = 0; k <= 40; k++) {
        const [x, y] = at((u * k) / 40);
        if (k === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      const [px, py] = at(u);
      const [qx, qy] = at(Math.min(1, u + 0.01));
      g.save();
      g.translate(px, py);
      g.rotate(Math.atan2(qy - py, qx - px));
      g.fillStyle = fg;
      g.beginPath();
      g.moveTo(20, 0);
      g.lineTo(-13, -11);
      g.lineTo(-6, 0);
      g.lineTo(-13, 11);
      g.closePath();
      g.fill();
      g.restore();

      g.fillStyle = fg;
      g.beginPath();
      g.arc(P[0], P[1], 8, 0, TAU);
      g.fill();
      // the destination answers when the aircraft arrives
      const ping = clamp01((u - 0.9) * 10);
      g.strokeStyle = accent;
      g.lineWidth = 2.5;
      g.globalAlpha = 1 - ((t * 0.7) % 1) * (0.4 + 0.6 * ping);
      g.beginPath();
      g.arc(P[6], P[7], 10 + ((t * 0.7) % 1) * 30 * (0.3 + ping), 0, TAU);
      g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = accent;
      g.beginPath();
      g.arc(P[6], P[7], 9, 0, TAU);
      g.fill();
    },

    // 02 the dome: rings light up outward, a survey line sweeps over, points fall in
    (g, t) => {
      const cx = CW / 2;
      const cy = 410;
      g.strokeStyle = fg;
      g.lineWidth = 2.2;
      for (let r = 52; r <= 372; r += 40) {
        const wave = Math.max(0, Math.sin(t * 1.5 - r * 0.017));
        g.globalAlpha = 0.16 + 0.8 * wave * wave;
        g.beginPath();
        g.arc(cx, cy, r, Math.PI, 0);
        g.stroke();
      }
      g.globalAlpha = 0.5;
      g.beginPath();
      g.moveTo(cx - 420, cy);
      g.lineTo(cx + 420, cy);
      g.stroke();
      g.fillStyle = fg;
      for (let i = 0; i < 46; i++) {
        const a = Math.PI + ((i * 0.6180339) % 1) * Math.PI;
        const fall = (t * (0.1 + ((i * 13) % 7) * 0.016) + i * 0.137) % 1;
        const r = 372 + (1 - fall) * 170;
        g.globalAlpha = fall * 0.8;
        g.fillRect(cx + Math.cos(a) * r - 2, cy + Math.sin(a) * r - 2, 4, 4);
      }
      const sweep = Math.PI + ((t * 0.16) % 1) * Math.PI;
      g.globalAlpha = 1;
      g.strokeStyle = accent;
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(sweep) * 388, cy + Math.sin(sweep) * 388);
      g.stroke();
    },

    // 03 a product in layers: it comes apart and goes back together
    (g, t) => {
      const layers: [number, number, string, string][] = [
        [300, 40, paper, 'BUN'],
        [330, 16, ink, 'SEAR'],
        [320, 28, paper, 'CHEESE'],
        [344, 13, accent, 'SAUCE'],
        [330, 22, ink, 'PATTY'],
        [300, 42, paper, 'BUN'],
      ];
      const open = ease(0.5 - 0.5 * Math.cos((t * TAU) / 5.5));
      const gap = 9 + open * 30;
      const total = layers.reduce((s, l) => s + l[1], 0) + gap * (layers.length - 1);
      let y = 280 - total / 2;
      const cx = 400;
      layers.forEach(([w, h, colour, name], i) => {
        const slide = (i % 2 ? 1 : -1) * open * 16;
        g.globalAlpha = 1;
        g.fillStyle = colour;
        g.fillRect(cx - w / 2 + slide, y, w, h);
        // each layer is named while the stack is open
        g.globalAlpha = open * 0.85;
        g.fillStyle = fg;
        g.fillRect(cx + 200, y + h / 2 - 1, 70 * open, 2);
        g.font = `500 15px ${MONO}`;
        g.textAlign = 'left';
        g.fillText(`0${i + 1}  ${name}`, cx + 284, y + h / 2 + 5);
        y += h + gap;
      });
      g.globalAlpha = 1;
    },

    // 04 four eras: four bands are painted in, one after another
    (g, t) => {
      const cyc = t % LOOP;
      const out = 1 - ease((cyc - 6.9) / 0.9);
      const colours = [ink, deep, graphite, accent];
      colours.forEach((c, i) => {
        const p = ease((cyc - 0.3 - i * 0.85) / 1.3);
        if (p <= 0) return;
        const x = 112 + i * 190;
        const top = 78 + i * 5;
        const h = (372 - i * 10) * p;
        g.globalAlpha = out;
        g.fillStyle = c;
        g.beginPath();
        g.moveTo(x, top);
        g.lineTo(x + 150, top - 8 + i * 4);
        // the wet edge of the stroke
        for (let k = 0; k <= 10; k++) {
          const bx = x + 156 - (k / 10) * 152;
          g.lineTo(bx, top + h + Math.sin(k * 1.7 + i * 2 + t * 3) * 5 * (1 - p * 0.6));
        }
        g.closePath();
        g.fill();
        if (p < 1) {
          g.fillStyle = fg;
          g.globalAlpha = out * 0.9;
          g.fillRect(x - 10, top + h - 3, 172, 6); // the brush
        }
      });
      g.globalAlpha = 1;
    },

    // 05 a house on a lake: water moving under a slow sun
    (g, t) => {
      const sunY = 150 - Math.sin(t * 0.32) * 34;
      g.fillStyle = accent;
      g.beginPath();
      g.arc(238, sunY, 30, 0, TAU);
      g.fill();
      g.fillStyle = paper;
      g.fillRect(560, 132, 190, 74);
      g.fillStyle = ink;
      g.fillRect(586, 158, 40, 48);
      g.fillRect(650, 158, 76, 22);
      g.fillStyle = accent;
      g.fillRect(552, 124, 206, 9);
      g.strokeStyle = fg;
      g.lineWidth = 2.2;
      for (let i = 0; i < 10; i++) {
        g.globalAlpha = 0.18 + i * 0.075;
        g.beginPath();
        for (let x = 0; x <= CW; x += 8) {
          const y = 222 + i * 23 + Math.sin(x / 78 + i * 0.9 + t * (0.9 + i * 0.07)) * (5 + i * 1.1);
          if (x === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
      // the sun on the water
      g.fillStyle = accent;
      for (let i = 0; i < 7; i++) {
        g.globalAlpha = 0.5 * (0.5 + 0.5 * Math.sin(t * 2.3 + i * 1.9)) * (1 - i / 8);
        const w = 44 - i * 4 + Math.sin(t * 1.4 + i) * 8;
        g.fillRect(238 - w / 2, 236 + i * 23, w, 3);
      }
      g.globalAlpha = 1;
    },
  ];
  const scene = scenes[index % scenes.length];

  return (g, t) => {
    g.globalAlpha = 1;
    g.setLineDash([]);
    g.fillStyle = bg;
    g.fillRect(0, 0, CW, CH);
    scene(g, t);

    // caption, and what marks this as a stand-in for the real reel
    g.globalAlpha = 1;
    g.setLineDash([]);
    g.fillStyle = fg;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.font = `700 19px ${MONO}`;
    g.fillText(`0${index + 1}`, 54, 60);
    g.font = `500 18px ${MONO}`;
    g.fillText(project.kind.toUpperCase(), 54, CH - 58);
    g.textAlign = 'right';
    g.globalAlpha = 0.55;
    g.font = `500 14px ${MONO}`;
    g.fillText('STAND-IN · REEL TO COME', CW - 112, 58);
    // a playhead, like a clip
    const play = (t % LOOP) / LOOP;
    g.globalAlpha = 0.25;
    g.fillRect(54, CH - 36, CW - 108, 2);
    g.globalAlpha = 1;
    g.fillStyle = accent;
    g.fillRect(54, CH - 36, (CW - 108) * play, 2);
    g.fillRect(54 + (CW - 108) * play - 1, CH - 41, 2, 12);
  };
}
