import { Framing, placePicture, Size } from './geometry';

const HD: Size = { width: 1920, height: 1080 };
const plain: Framing = { rotation: 0, mirrored: false, zoom: 1, panX: 0, panY: 0 };

/** Where the corners of the source end up: top left, top right, bottom right, bottom left. */
function corners(source: Size, framing: Partial<Framing>, output: Size): number[][] {
  const { matrix } = placePicture(source, { ...plain, ...framing }, output);
  const [a, b, c, d, e, f] = matrix;
  const { width: w, height: h } = source;
  return [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ].map(([x, y]) =>
    [a * x + c * y + e, b * x + d * y + f].map((v) => Math.round(v * 1e6) / 1e6 + 0),
  );
}

describe('placePicture', () => {
  it('fills an output of the same shape', () => {
    expect(corners({ width: 3840, height: 2160 }, {}, HD)).toEqual([
      [0, 0],
      [1920, 0],
      [1920, 1080],
      [0, 1080],
    ]);
  });

  it('leaves bars at the sides or above and below', () => {
    const [topLeft, , bottomRight] = corners({ width: 1080, height: 1920 }, {}, HD);
    expect(topLeft).toEqual([656.25, 0]);
    expect(bottomRight).toEqual([1263.75, 1080]);
    const wide = corners(HD, {}, { width: 1080, height: 1080 });
    expect(wide[0]).toEqual([0, 236.25]);
    expect(wide[2]).toEqual([1080, 843.75]);
  });

  // A 200 x 100 picture in 400 x 400. Values are worked out by hand.
  const small: Size = { width: 200, height: 100 };
  const square: Size = { width: 400, height: 400 };

  it.each<[string, Partial<Framing>, number[][]]>([
    [
      '0',
      { rotation: 0 },
      [
        [0, 100],
        [400, 100],
        [400, 300],
        [0, 300],
      ],
    ],
    [
      '90 clockwise',
      { rotation: 90 },
      [
        [300, 0],
        [300, 400],
        [100, 400],
        [100, 0],
      ],
    ],
    [
      '180',
      { rotation: 180 },
      [
        [400, 300],
        [0, 300],
        [0, 100],
        [400, 100],
      ],
    ],
    [
      '270',
      { rotation: 270 },
      [
        [100, 400],
        [100, 0],
        [300, 0],
        [300, 400],
      ],
    ],
    [
      '0 mirrored',
      { rotation: 0, mirrored: true },
      [
        [400, 100],
        [0, 100],
        [0, 300],
        [400, 300],
      ],
    ],
    [
      '90 mirrored',
      { rotation: 90, mirrored: true },
      [
        [100, 0],
        [100, 400],
        [300, 400],
        [300, 0],
      ],
    ],
    [
      '270 mirrored',
      { rotation: 270, mirrored: true },
      [
        [300, 400],
        [300, 0],
        [100, 0],
        [100, 400],
      ],
    ],
    // Zoom 3 makes it 1200 x 600: 400 too much on each side, 100 above and below.
    [
      'pan right',
      { zoom: 3, panX: 1 },
      [
        [-800, -100],
        [400, -100],
        [400, 500],
        [-800, 500],
      ],
    ],
    [
      'pan up left',
      { zoom: 3, panX: -1, panY: -1 },
      [
        [0, 0],
        [1200, 0],
        [1200, 600],
        [0, 600],
      ],
    ],
    [
      'pan half down',
      { zoom: 3, panY: 0.5 },
      [
        [-400, -150],
        [800, -150],
        [800, 450],
        [-400, 450],
      ],
    ],
    [
      'turned, mirrored and panned to the bottom right',
      { rotation: 90, mirrored: true, zoom: 3, panX: 1, panY: 1 },
      [
        [-200, -800],
        [-200, 400],
        [400, 400],
        [400, -800],
      ],
    ],
  ])('rotation %s', (_name, framing, expected) => {
    expect(corners(small, framing, square)).toEqual(expected);
  });

  it('shows the right edge on screen when panned right, mirrored or not', () => {
    for (const mirrored of [false, true]) {
      const x = corners(small, { zoom: 3, panX: 1, mirrored }, square).map((corner) => corner[0]);
      expect(Math.max(...x)).toBe(400);
    }
  });

  it('flips exactly what is on screen when panX is negated with mirrored', () => {
    const before = corners(small, { zoom: 3, panX: 0.4, rotation: 90 }, square);
    const after = corners(small, { zoom: 3, panX: -0.4, rotation: 90, mirrored: true }, square);
    expect(after).toEqual(before.map(([x, y]) => [400 - x, y]));
  });

  it('does not pan where the picture fits', () => {
    // 400 x 200 at zoom 1.5 is 600 x 300: too wide, but not too high.
    const placement = placePicture(small, { ...plain, zoom: 1.5, panX: 1, panY: 1 }, square);
    expect(placement.overflowX).toBe(100);
    expect(placement.overflowY).toBe(0);
    expect(corners(small, { zoom: 1.5, panY: 1 }, square)).toEqual(
      corners(small, { zoom: 1.5 }, square),
    );
  });
});
