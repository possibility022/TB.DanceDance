import { parseVp9KeyFrame } from '../media/vp9';

/** Byte 4 of a profile 0 key frame starts with the number of the matrix, 3 bits. 1 is BT.601. */
const MATRIX_BYTE = 4;
const BT601_BITS = 1 << 5;

/**
 * Firefox converts pictures with BT.601 but reports BT.709, and leaves the matrix in the VP9 frame unknown, so every
 * player guesses. This writes BT.601 into such a key frame and returns the true colours; null when nothing was missing.
 */
export function completeFrameColors(data: Uint8Array): VideoColorSpaceInit | null {
  const frame = parseVp9KeyFrame(data);
  if (!frame || frame.profile !== 0 || frame.colorSpace.matrix) return null;
  // 4 and 6 also have no name in WebCodecs, but they are not unknown.
  if (data[MATRIX_BYTE] >> 5 !== 0) return null;
  data[MATRIX_BYTE] |= BT601_BITS;
  return { ...frame.colorSpace, matrix: 'smpte170m' };
}
