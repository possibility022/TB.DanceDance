import { vp9ColorSpace } from './vp9-color';

const packet = (first: number, color: number, isKey = true) => ({
  data: Uint8Array.of(first, 0x49, 0x83, 0x42, color),
  timestamp: 0,
  duration: null,
  isKey,
});

describe('vp9ColorSpace', () => {
  it('reads matrix and range', () => {
    expect(vp9ColorSpace(packet(0x82, 0b0000_0000))).toMatchObject({
      matrix: 'smpte170m',
      fullRange: false,
    });
    expect(vp9ColorSpace(packet(0x82, 0b0101_0000))).toMatchObject({
      matrix: 'bt709',
      fullRange: true,
    });
  });

  it('leaves what it does not know to the browser', () => {
    expect(vp9ColorSpace(packet(0x82, 0b1010_0000))).toBeUndefined();
    expect(vp9ColorSpace(packet(0xa2, 0))).toBeUndefined();
    expect(vp9ColorSpace(packet(0x86, 0, false))).toBeUndefined();
  });
});
