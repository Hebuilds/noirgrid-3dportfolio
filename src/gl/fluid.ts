import * as THREE from 'three';

/**
 * Small 2D fluid simulation used as the reveal mask.
 * The dye texture's red channel is "how revealed" each screen point is (0..1).
 * Velocity is stored in sim texels per second.
 */

const VERT = /* glsl */ `
uniform vec2 uTexel;
varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  vL = vUv - vec2(uTexel.x, 0.0);
  vR = vUv + vec2(uTexel.x, 0.0);
  vT = vUv + vec2(0.0, uTexel.y);
  vB = vUv - vec2(0.0, uTexel.y);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const HEAD = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;
`;

const SPLAT = HEAD + /* glsl */ `
uniform sampler2D uTarget;
uniform float uAspect;
uniform vec2 uPoint;
uniform vec3 uColor;
uniform float uRadius;
uniform float uMax;
void main() {
  vec2 p = vUv - uPoint;
  p.x *= uAspect;
  float g = exp(-dot(p, p) / (uRadius * uRadius));
  vec3 base = texture2D(uTarget, vUv).xyz;
  vec3 added = base + uColor * g;
  vec3 held = max(base, uColor * g);
  gl_FragColor = vec4(mix(added, held, uMax), 1.0);
}`;

const ADVECT = HEAD + /* glsl */ `
uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform vec2 uVelTexel;
uniform float uDt;
uniform float uDissipation;
void main() {
  vec2 coord = vUv - uDt * texture2D(uVelocity, vUv).xy * uVelTexel;
  gl_FragColor = texture2D(uSource, coord) / (1.0 + uDissipation * uDt);
}`;

const DIVERGENCE = HEAD + /* glsl */ `
uniform sampler2D uVelocity;
void main() {
  float L = texture2D(uVelocity, vL).x;
  float R = texture2D(uVelocity, vR).x;
  float T = texture2D(uVelocity, vT).y;
  float B = texture2D(uVelocity, vB).y;
  vec2 C = texture2D(uVelocity, vUv).xy;
  if (vL.x < 0.0) L = -C.x;
  if (vR.x > 1.0) R = -C.x;
  if (vT.y > 1.0) T = -C.y;
  if (vB.y < 0.0) B = -C.y;
  gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
}`;

const CURL = HEAD + /* glsl */ `
uniform sampler2D uVelocity;
void main() {
  float L = texture2D(uVelocity, vL).y;
  float R = texture2D(uVelocity, vR).y;
  float T = texture2D(uVelocity, vT).x;
  float B = texture2D(uVelocity, vB).x;
  gl_FragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
}`;

const VORTICITY = HEAD + /* glsl */ `
uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform float uStrength;
uniform float uDt;
void main() {
  float L = texture2D(uCurl, vL).x;
  float R = texture2D(uCurl, vR).x;
  float T = texture2D(uCurl, vT).x;
  float B = texture2D(uCurl, vB).x;
  float C = texture2D(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= uStrength * C;
  force.y *= -1.0;
  vec2 vel = texture2D(uVelocity, vUv).xy + force * uDt;
  gl_FragColor = vec4(clamp(vel, -2000.0, 2000.0), 0.0, 1.0);
}`;

const PRESSURE = HEAD + /* glsl */ `
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
void main() {
  float L = texture2D(uPressure, vL).x;
  float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x;
  float B = texture2D(uPressure, vB).x;
  float div = texture2D(uDivergence, vUv).x;
  gl_FragColor = vec4((L + R + B + T - div) * 0.25, 0.0, 0.0, 1.0);
}`;

const GRADIENT = HEAD + /* glsl */ `
uniform sampler2D uPressure;
uniform sampler2D uVelocity;
void main() {
  float L = texture2D(uPressure, vL).x;
  float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x;
  float B = texture2D(uPressure, vB).x;
  vec2 vel = texture2D(uVelocity, vUv).xy - vec2(R - L, T - B);
  gl_FragColor = vec4(vel, 0.0, 1.0);
}`;

const SCALE = HEAD + /* glsl */ `
uniform sampler2D uSource;
uniform float uValue;
void main() {
  gl_FragColor = uValue * texture2D(uSource, vUv);
}`;

interface DoubleTarget {
  read: THREE.WebGLRenderTarget;
  write: THREE.WebGLRenderTarget;
  swap(): void;
  dispose(): void;
}

interface Splat {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  amount: number;
}

export interface FluidOptions {
  simHeight?: number;
  dyeHeight?: number;
  pressureIterations?: number;
  curl?: number;
  velocityDissipation?: number;
  dyeDissipation?: number;
}

export class Fluid {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private quad: THREE.Mesh;
  private opts: Required<FluidOptions>;
  private aspect = 1;
  private simW = 1;
  private simH = 1;
  private velocity!: DoubleTarget;
  private dye!: DoubleTarget;
  private pressure!: DoubleTarget;
  private divergence!: THREE.WebGLRenderTarget;
  private curl!: THREE.WebGLRenderTarget;
  private queue: Splat[] = [];
  private mats: Record<string, THREE.ShaderMaterial>;

  constructor(renderer: THREE.WebGLRenderer, options: FluidOptions = {}) {
    this.renderer = renderer;
    this.opts = {
      simHeight: 96,
      dyeHeight: 360,
      pressureIterations: 14,
      curl: 10,
      velocityDissipation: 1.6,
      dyeDissipation: 1.15,
      ...options,
    };

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const make = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader,
        uniforms: { uTexel: { value: new THREE.Vector2() }, ...uniforms },
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
      });
    this.mats = {
      splat: make(SPLAT, {
        uTarget: { value: null },
        uAspect: { value: 1 },
        uPoint: { value: new THREE.Vector2() },
        uColor: { value: new THREE.Vector3() },
        uRadius: { value: 0.1 },
        uMax: { value: 0 },
      }),
      advect: make(ADVECT, {
        uVelocity: { value: null },
        uSource: { value: null },
        uVelTexel: { value: new THREE.Vector2() },
        uDt: { value: 0.016 },
        uDissipation: { value: 1 },
      }),
      divergence: make(DIVERGENCE, { uVelocity: { value: null } }),
      curl: make(CURL, { uVelocity: { value: null } }),
      vorticity: make(VORTICITY, {
        uVelocity: { value: null },
        uCurl: { value: null },
        uStrength: { value: this.opts.curl },
        uDt: { value: 0.016 },
      }),
      pressure: make(PRESSURE, { uPressure: { value: null }, uDivergence: { value: null } }),
      gradient: make(GRADIENT, { uPressure: { value: null }, uVelocity: { value: null } }),
      scale: make(SCALE, { uSource: { value: null }, uValue: { value: 0.8 } }),
    };
    this.quad = new THREE.Mesh(geo, this.mats.scale);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.resize(1);
  }

  /** The reveal mask (red channel). */
  get texture(): THREE.Texture {
    return this.dye.read.texture;
  }

  /** The flow (xy), in sim texels per second. Divide by simSize for viewport fractions. */
  get velocityTexture(): THREE.Texture {
    return this.velocity.read.texture;
  }

  get simSize(): [number, number] {
    return [this.simW, this.simH];
  }

  resize(aspect: number): void {
    this.aspect = aspect;
    const simH = this.opts.simHeight;
    const simW = Math.max(8, Math.round(simH * aspect));
    const dyeH = this.opts.dyeHeight;
    const dyeW = Math.max(8, Math.round(dyeH * aspect));
    if (this.velocity) {
      this.velocity.dispose();
      this.dye.dispose();
      this.pressure.dispose();
      this.divergence.dispose();
      this.curl.dispose();
    }
    this.simW = simW;
    this.simH = simH;
    this.velocity = this.double(simW, simH);
    this.pressure = this.double(simW, simH);
    this.divergence = this.target(simW, simH);
    this.curl = this.target(simW, simH);
    this.dye = this.double(dyeW, dyeH);
  }

  /**
   * Queue a splat. x, y are viewport fractions (y up). vx, vy are viewport
   * fractions per second. radius is in viewport heights.
   */
  splat(x: number, y: number, vx: number, vy: number, radius: number, amount: number): void {
    if (this.queue.length < 24) this.queue.push({ x, y, vx, vy, radius, amount });
  }

  step(dt: number): void {
    const r = this.renderer;
    const m = this.mats;
    const prevTarget = r.getRenderTarget();
    const simTexel = new THREE.Vector2(1 / this.simW, 1 / this.simH);
    const dyeTexel = new THREE.Vector2(1 / this.dye.read.width, 1 / this.dye.read.height);

    // pointer input
    for (const s of this.queue) {
      const u = m.splat.uniforms;
      u.uAspect.value = this.aspect;
      u.uPoint.value.set(s.x, s.y);
      u.uRadius.value = s.radius;

      u.uTarget.value = this.velocity.read.texture;
      u.uColor.value.set(s.vx * this.simW, s.vy * this.simH, 0);
      u.uMax.value = 0;
      this.blit(this.velocity.write, m.splat, simTexel);
      this.velocity.swap();

      u.uTarget.value = this.dye.read.texture;
      u.uColor.value.set(s.amount, s.amount, s.amount);
      u.uMax.value = 1;
      this.blit(this.dye.write, m.splat, dyeTexel);
      this.dye.swap();
    }
    this.queue.length = 0;

    // swirl
    m.curl.uniforms.uVelocity.value = this.velocity.read.texture;
    this.blit(this.curl, m.curl, simTexel);
    m.vorticity.uniforms.uVelocity.value = this.velocity.read.texture;
    m.vorticity.uniforms.uCurl.value = this.curl.texture;
    m.vorticity.uniforms.uDt.value = dt;
    this.blit(this.velocity.write, m.vorticity, simTexel);
    this.velocity.swap();

    // make the flow incompressible
    m.divergence.uniforms.uVelocity.value = this.velocity.read.texture;
    this.blit(this.divergence, m.divergence, simTexel);
    m.scale.uniforms.uSource.value = this.pressure.read.texture;
    m.scale.uniforms.uValue.value = 0.8;
    this.blit(this.pressure.write, m.scale, simTexel);
    this.pressure.swap();
    m.pressure.uniforms.uDivergence.value = this.divergence.texture;
    for (let i = 0; i < this.opts.pressureIterations; i++) {
      m.pressure.uniforms.uPressure.value = this.pressure.read.texture;
      this.blit(this.pressure.write, m.pressure, simTexel);
      this.pressure.swap();
    }
    m.gradient.uniforms.uPressure.value = this.pressure.read.texture;
    m.gradient.uniforms.uVelocity.value = this.velocity.read.texture;
    this.blit(this.velocity.write, m.gradient, simTexel);
    this.velocity.swap();

    // move velocity, then the mask, along the flow
    const a = m.advect.uniforms;
    a.uDt.value = dt;
    a.uVelTexel.value.copy(simTexel);
    a.uVelocity.value = this.velocity.read.texture;
    a.uSource.value = this.velocity.read.texture;
    a.uDissipation.value = this.opts.velocityDissipation;
    this.blit(this.velocity.write, m.advect, simTexel);
    this.velocity.swap();

    a.uVelocity.value = this.velocity.read.texture;
    a.uSource.value = this.dye.read.texture;
    a.uDissipation.value = this.opts.dyeDissipation;
    this.blit(this.dye.write, m.advect, dyeTexel);
    this.dye.swap();

    r.setRenderTarget(prevTarget);
  }

  private blit(target: THREE.WebGLRenderTarget, material: THREE.ShaderMaterial, texel: THREE.Vector2): void {
    material.uniforms.uTexel.value.copy(texel);
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  private target(w: number, h: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
  }

  private double(w: number, h: number): DoubleTarget {
    const t = {
      read: this.target(w, h),
      write: this.target(w, h),
      swap() {
        const tmp = t.read;
        t.read = t.write;
        t.write = tmp;
      },
      dispose() {
        t.read.dispose();
        t.write.dispose();
      },
    };
    return t;
  }
}
