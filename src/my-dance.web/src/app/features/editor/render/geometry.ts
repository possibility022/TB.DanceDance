import { Clip } from '../model/project';

export interface Size {
  readonly width: number;
  readonly height: number;
}

export type Framing = Pick<Clip, 'rotation' | 'mirrored' | 'zoom' | 'panX' | 'panY'>;

/** In the order of `CanvasRenderingContext2D.transform`: x' = a*x + c*y + e, y' = b*x + d*y + f. */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export interface Placement {
  /** From source pixels (0,0 is the top left of the unrotated picture) to output pixels. */
  readonly matrix: Matrix;
  /**
   * How far the picture sticks out on each side when centred, in output pixels; 0 when it fits.
   * Dragging the picture by `dx` changes `panX` by `-dx / overflowX`.
   */
  readonly overflowX: number;
  readonly overflowY: number;
}

const QUARTER_TURNS = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] } as const;

/**
 * Places the picture: rotate clockwise, mirror left-right, fit inside the output, zoom, pan.
 *
 * The pan comes last, so it is about what the viewer sees: +1 always shows the right (or bottom)
 * edge of the picture on screen, mirrored or not. The other side of that: mirroring a clip that is
 * panned to the side shows a different part of the source. To flip exactly what is on screen,
 * negate `panX` together with `mirrored`.
 */
export function placePicture(source: Size, framing: Framing, output: Size): Placement {
  const [cos, sin] = QUARTER_TURNS[framing.rotation];
  const sideways = sin !== 0;
  const width = sideways ? source.height : source.width;
  const height = sideways ? source.width : source.height;

  const scale = Math.min(output.width / width, output.height / height) * framing.zoom;
  const overflowX = Math.max(0, (width * scale - output.width) / 2);
  const overflowY = Math.max(0, (height * scale - output.height) / 2);

  const flip = framing.mirrored ? -1 : 1;
  const a = flip * cos * scale;
  const b = sin * scale;
  const c = flip * -sin * scale;
  const d = cos * scale;
  const centerX = output.width / 2 - framing.panX * overflowX;
  const centerY = output.height / 2 - framing.panY * overflowY;
  const e = centerX - (a * source.width + c * source.height) / 2;
  const f = centerY - (b * source.width + d * source.height) / 2;
  return { matrix: [a, b, c, d, e, f], overflowX, overflowY };
}
