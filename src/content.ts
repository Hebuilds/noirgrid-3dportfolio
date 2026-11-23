/** All copy for the site lives here. */

export const SITE = {
  studio: 'NOIRGRID',
  tagline: 'Independent web studio',
  city: 'Kigali, Rwanda',
  coords: '1.9441° S · 30.0619° E',
  timeZone: 'Africa/Kigali',
};

/** The scenes of the page, in order. `at` is where each begins, in screens of scroll. */
export const SCENES = [
  { no: '01', name: 'Portrait', at: 0 },
  { no: '02', name: 'Unbuild', at: 0.35 },
  { no: '03', name: 'Work', at: 2.45 },
  { no: '04', name: 'Grid', at: 5.25 },
  { no: '05', name: 'Contact', at: 6.5 },
];

/** Lines spoken over the unbuild. */
export const LINES = {
  a: ['This head is built', 'from the work.'],
  b: ['Take it apart.', 'Every part is a project.'],
};

export interface Project {
  title: string;
  kind: string;
  meta: string;
  /** Live link. Leave empty until there is one: no link is shown. */
  url: string;
  /** Path under /public to a 16:10 screenshot. Empty = a drawn, moving stand-in card. */
  image: string;
  /** Path under /public to a short muted 16:10 screen recording (mp4 or webm). Plays while the card is in front. */
  video: string;
}

/** STAND-INS: titles are real; `url`, `image` and `video` are waiting on Yves. */
export const PROJECTS: Project[] = [
  { title: 'RwandAir', kind: 'A330 scroll film', meta: 'Blender · React Three Fiber · KTX2 frames', url: '', image: '', video: '' },
  { title: 'KCC Dome', kind: 'A descent into Kigali', meta: 'Three.js · particles · ring tunnel', url: '', image: '', video: '' },
  { title: 'NOIRGRID Burgers', kind: '3D product showcase', meta: 'Blender · Next.js · GSAP', url: '', image: '', video: '' },
  { title: 'Rwanda, painted', kind: 'A country in four eras', meta: 'Hand-painted scenes · scroll', url: '', image: '', video: '' },
  { title: 'Ituze Residence', kind: 'Lake Kivu real estate', meta: 'Next.js · React Three Fiber · GSAP', url: '', image: '', video: '' },
];

export const ABOUT = {
  lead: 'NOIRGRID is an independent web studio in Kigali. The sites it makes behave like objects: you can turn them, open them and take them apart.',
  specs: [
    ['Design', 'Art direction, type, layout'],
    ['3D', 'Blender models, bakes, frame films'],
    ['Code', 'Three.js, GLSL, GSAP, Next.js'],
    ['Based', 'Kigali, Rwanda · UTC+2'],
    ['Speaks', 'English, French, Kinyarwanda'],
  ],
};

/** STAND-INS: real addresses to come from Yves. Empty = the button does nothing yet. */
export const CONTACT = {
  lead: 'Have a site that should stop people in the first three seconds?',
  email: '',
  whatsapp: '',
};

export interface LabelDef {
  id: string;
  /** anchor on the photo: fractions across and down */
  u: number;
  v: number;
  side: 'l' | 'r';
  /** label height, as a fraction down the photo */
  y: number;
  title: string;
  sub: string;
}

/** Annotations that appear around the head as it is revealed. */
export const LABELS: LabelDef[] = [
  { id: '01', u: 0.43, v: 0.11, side: 'l', y: 0.05, title: 'Concept', sub: 'The idea, before any pixels' },
  { id: '02', u: 0.615, v: 0.3, side: 'r', y: 0.2, title: 'Three.js + GLSL', sub: 'Real-time 3D in the browser' },
  { id: '03', u: 0.405, v: 0.435, side: 'l', y: 0.6, title: 'Art direction', sub: 'Type, colour, layout' },
  { id: '04', u: 0.655, v: 0.52, side: 'r', y: 0.66, title: 'Blender → web', sub: 'Models, bakes, frame films' },
  { id: '05', u: 0.42, v: 0.7, side: 'l', y: 0.76, title: 'Motion', sub: 'GSAP, scroll-driven scenes' },
];

/** Micro-print on the panels. Real things: the stack, the work, the place. */
export const PRINT = {
  heads: [
    'NOIRGRID',
    'KIGALI — RW',
    'THREE.JS r187',
    'BLENDER → GLB',
    'GSAP · SCROLL',
    'WEBGL2',
    'RWANDAIR',
    'KCC DOME',
    'NOIRGRID BURGERS',
    'RWANDA, PAINTED',
    'ITUZE RESIDENCE',
    'PANEL SPEC',
  ],
  lines: [
    'independent web studio',
    'design / 3d / development',
    '01.9441 S  030.0619 E',
    'alt 1567 m  utc+02:00',
    'glsl es 3.00 — one canvas',
    'vite + typescript',
    'scroll film, a330, ktx2',
    'particle descent, ring tunnel',
    '3d showcase, r3f + gsap',
    'four eras, painted by hand',
    'lake kivu, light mode',
    'instanced draw, 1 call',
    'depth map 512 x 405',
    'fluid mask 96 / 360',
    'en / fr / rw',
    '60 fps or it does not ship',
    'built like an object',
    'turn it over, look inside',
    'rev 2026-11',
    'no templates were harmed',
  ],
  glyphs: ['N', 'O', 'I', 'R', 'G', 'R', 'I', 'D', '01', '02', '03', '04', '05', 'RW', '3D', 'GL'],
  code: [
    'uniform sampler2D uMask;',
    'float m = texture(uMask, uv).r;',
    'float p = smoothstep(.10, .48, m);',
    'vec3 wp = iPos + N * lift;',
    'lp *= backOut(p);',
    'gl_Position = proj * mv;',
    'fluid.splat(x, y, vx, vy);',
    'fluid.step(dt);',
    'head.rotation.y = lerp(a, b, k);',
    'for (const panel of head) {',
    '  panel.rise();',
    '}',
    'gsap.to(flood, { value: 1 });',
    'const depth = relief.sample(u, v);',
    'if (cov >= 0.5) rects.push(r);',
    'export const studio = "NOIRGRID";',
  ],
};
