/**
 * Everything the scroll timeline directs, in one object. The timeline tweens
 * these numbers; the 3D scene and the page read them every frame.
 */
export interface Shot {
  /** 0 photograph … 1 head fully rebuilt in panels */
  flood: number;
  /** 0 panels on the head … 1 panels loose, in orbit */
  detach: number;
  /** 0 … 1 panels laid flat as a mosaic of the portrait */
  grid: number;
  /** 1 = the pointer uncovers the photograph instead of the panels */
  invert: number;
  /** 0 light ground … 1 dark ground */
  night: number;
  /** letterbox bars, 0 out … 1 in */
  bars: number;
  /** camera distance as a multiple of the hero framing (<1 is closer) */
  dolly: number;
  /** move the subject sideways / up, in head heights (scaled down on narrow screens) */
  panX: number;
  panY: number;
  /** extra turn of the head, radians */
  turnY: number;
  turnX: number;
  /** 0 … 1 the dark core becomes the lit centrepiece */
  core: number;
  /** 0 … 1 project cards presented */
  cards: number;
  /** which project card is in front */
  ring: number;
}

export function createShot(): Shot {
  return {
    flood: 0,
    detach: 0,
    grid: 0,
    invert: 0,
    night: 0,
    bars: 0,
    dolly: 1,
    panX: 0,
    panY: 0,
    turnY: 0,
    turnX: 0,
    core: 0,
    cards: 0,
    ring: 0,
  };
}
