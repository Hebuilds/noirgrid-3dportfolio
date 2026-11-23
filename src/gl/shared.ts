import * as THREE from 'three';
import { rgb, type Palette } from '../palette';

/** Uniforms every layer of the head reads, so they stay in step. */
export interface SharedUniforms {
  [key: string]: THREE.IUniform;
  uMask: THREE.IUniform<THREE.Texture | null>;
  uRes: THREE.IUniform<THREE.Vector2>;
  uFlood: THREE.IUniform<number>;
  uFloodOrigin: THREE.IUniform<THREE.Vector2>;
  uInvert: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
  uInk: THREE.IUniform<THREE.Vector3>;
  uDeep: THREE.IUniform<THREE.Vector3>;
  uAccent: THREE.IUniform<THREE.Vector3>;
}

export function createSharedUniforms(palette: Palette): SharedUniforms {
  return {
    uMask: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uFlood: { value: 0 },
    uFloodOrigin: { value: new THREE.Vector2(0, 0) },
    uInvert: { value: 0 },
    uTime: { value: 0 },
    uInk: { value: new THREE.Vector3(...rgb(palette.ink)) },
    uDeep: { value: new THREE.Vector3(...rgb(palette.deep)) },
    uAccent: { value: new THREE.Vector3(...rgb(palette.accent)) },
  };
}

/**
 * GLSL: how revealed a point is (0 photograph, 1 panels). `m` is the fluid
 * mask there, `local` the point in head space. uFlood grows a full reveal
 * outward from the nose. With uInvert the pointer does the opposite: the head
 * is panels and the trail uncovers the photograph.
 */
export const REVEAL_GLSL = /* glsl */ `
uniform float uFlood;
uniform vec2 uFloodOrigin;
uniform float uInvert;
float revealAt(float m, vec2 local) {
  float d = distance(local, uFloodOrigin);
  float wave = smoothstep(0.0, 0.42, uFlood * 3.5 - d);
  float covered = wave * (1.0 - smoothstep(0.08, 0.5, m));
  return mix(max(m, wave), covered, uInvert);
}
`;
