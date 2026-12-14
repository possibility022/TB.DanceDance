import { describe, expect, it } from 'vitest';
import { colourElement, completeColorSpace, readColour } from './color-space';
import { EbmlId, children, element, uintElement } from './ebml';

const content = (colour: Uint8Array) => [...children(colour)][0].data;

describe('Colour element', () => {
  it.each<Record<string, unknown>>([
    { matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', fullRange: true },
    { matrix: 'smpte170m', primaries: 'smpte170m', transfer: 'smpte170m', fullRange: false },
    { matrix: 'bt2020-ncl', primaries: 'bt2020', transfer: 'hlg', fullRange: false },
    { matrix: 'bt470bg', primaries: 'smpte432', transfer: 'iec61966-2-1', fullRange: true },
  ])('reads back what was written: $matrix', (color) => {
    expect(readColour(content(colourElement(color as VideoColorSpaceInit)))).toEqual(color);
  });

  it('uses the numbers of the standard', () => {
    const color = { matrix: 'bt709', primaries: 'smpte170m', fullRange: true } as const;
    const fields = [...children(content(colourElement(color)))].map(({ id, data }) => [
      id,
      ...data,
    ]);
    expect(fields).toEqual([
      [EbmlId.MatrixCoefficients, 1],
      [EbmlId.ColourRange, 2],
      [EbmlId.ColourPrimaries, 6],
    ]);
  });

  it('is left out when nothing is known', () => {
    expect(colourElement({}).length).toBe(0);
    expect(colourElement({ matrix: null, fullRange: null }).length).toBe(0);
  });

  it('skips unspecified values and HDR metadata', () => {
    const colour = element(
      EbmlId.Colour,
      uintElement(EbmlId.MatrixCoefficients, 2),
      uintElement(EbmlId.ColourRange, 0),
      element(EbmlId.MasteringMetadata, new Uint8Array(40)),
    );
    expect(Object.values(readColour(content(colour))).every((v) => v === undefined)).toBe(true);
  });
});

// All of these were compared with what <video> shows in Chromium.
describe('completeColorSpace', () => {
  it('takes unknown colours for limited BT.601', () => {
    expect(completeColorSpace({})).toEqual({
      matrix: 'smpte170m',
      primaries: 'smpte170m',
      transfer: 'smpte170m',
      fullRange: false,
    });
  });

  it('uses the stream when the container says nothing', () => {
    expect(completeColorSpace({}, { matrix: 'bt709', fullRange: true })).toEqual({
      matrix: 'bt709',
      primaries: 'bt709',
      transfer: 'bt709',
      fullRange: true,
    });
  });

  it('prefers the container', () => {
    const container = { matrix: 'smpte170m', primaries: 'bt709', transfer: 'bt709' } as const;
    expect(completeColorSpace(container, { matrix: 'bt709', fullRange: true })).toEqual({
      ...container,
      fullRange: false,
    });
  });
});
