import { EncodedPacket } from '../media/media-types';

/**
 * The colours of a VP9 key frame. Chrome's VideoDecoder does not look for them in the video and assumes BT.709 with
 * limited range, so without this the result would have other colours than the preview.
 */
export function vp9ColorSpace({ data, isKey }: EncodedPacket): VideoColorSpaceInit | undefined {
  // Bits: marker 2, profile 2, existing frame 1, inter frame 1, show 1, error resilience 1,
  // sync code 24, colour space 3, full range 1. Higher profiles have more fields in between.
  const isProfile0 = data[0] >> 4 === 0b1000;
  if (!isKey || data.length < 5 || !isProfile0) return undefined;
  const matrix = VP9_MATRICES[data[4] >> 5];
  if (!matrix) return undefined;
  const fullRange = (data[4] & 0b10000) !== 0;
  return { matrix, primaries: 'bt709', transfer: 'bt709', fullRange };
}

/** 0 means "not given", which players show as BT.601. The others are BT.601, BT.709 and SMPTE 170M. */
const VP9_MATRICES: readonly (VideoMatrixCoefficients | undefined)[] = [
  'smpte170m',
  'smpte170m',
  'bt709',
  'smpte170m',
];
