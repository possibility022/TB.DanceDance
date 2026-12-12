import { parseVp9KeyFrame } from '../media/vp9';
import { completeFrameColors } from './frame-colors';

/** The start of a 1280x720 key frame with the given matrix number and range bit. */
const keyFrame = (matrix: number, fullRange: 0 | 1) => {
  // After the range bit come 16 bits width - 1 and 16 bits height - 1.
  const tail = (BigInt(1279) << 16n) | BigInt(719);
  const bits = (BigInt((matrix << 1) | fullRange) << 36n) | (tail << 4n);
  const data = [0x82, 0x49, 0x83, 0x42];
  for (let shift = 32n; shift >= 0n; shift -= 8n) data.push(Number((bits >> shift) & 255n));
  return Uint8Array.from(data);
};

describe('completeFrameColors', () => {
  it('names the matrix when the encoder did not', () => {
    const data = keyFrame(0, 0);
    expect(completeFrameColors(data)).toEqual({ matrix: 'smpte170m', fullRange: false });
    expect(data).toEqual(keyFrame(1, 0));
    expect(parseVp9KeyFrame(data)).toMatchObject({ width: 1280, height: 720 });
  });

  it('leaves other frames alone', () => {
    for (const data of [
      keyFrame(2, 1),
      keyFrame(1, 0),
      keyFrame(4, 0),
      Uint8Array.of(0x86, 0, 0),
    ]) {
      const before = data.slice();
      expect(completeFrameColors(data)).toBeNull();
      expect(data).toEqual(before);
    }
  });
});
