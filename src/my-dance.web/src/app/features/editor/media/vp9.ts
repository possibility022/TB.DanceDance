/** Reads the start of a VP9 frame: containers do not say the profile and bit depth,
 * and not always the colours. */

export interface Vp9KeyFrame {
  readonly profile: number;
  readonly bitDepth: 8 | 10 | 12;
  readonly width: number;
  readonly height: number;
  readonly colorSpace: VideoColorSpaceInit;
}

const COLOR_SPACE_RGB = 7;
/** By the number in the frame. The missing ones are unknown or have no name in WebCodecs. */
const MATRICES: Readonly<Record<number, string>> = {
  1: 'smpte170m',
  2: 'bt709',
  3: 'smpte170m',
  5: 'bt2020-ncl',
  [COLOR_SPACE_RGB]: 'rgb',
};

class BitReader {
  private pos = 0;

  constructor(private readonly bytes: Uint8Array) {}

  get overrun(): boolean {
    return this.pos > this.bytes.length * 8;
  }

  read(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++, this.pos++) {
      const byte = this.bytes[this.pos >> 3] ?? 0;
      value = value * 2 + ((byte >> (7 - (this.pos & 7))) & 1);
    }
    return value;
  }
}

/** Null when the data is not a key frame. A superframe is judged by its first frame. */
export function parseVp9KeyFrame(data: Uint8Array): Vp9KeyFrame | null {
  const bits = new BitReader(data);
  if (bits.read(2) !== 2) return null;
  const profile = bits.read(1) + 2 * bits.read(1);
  if (profile === 3 && bits.read(1) !== 0) return null;
  const showExistingFrame = bits.read(1);
  if (showExistingFrame) return null;
  const isInterFrame = bits.read(1);
  if (isInterFrame) return null;
  bits.read(2); // show_frame, error_resilient_mode
  if (bits.read(24) !== 0x498342) return null;

  const bitDepth = profile < 2 ? 8 : bits.read(1) ? 12 : 10;
  const hasSubsamplingBits = profile === 1 || profile === 3;
  const colorSpace = bits.read(3);
  let fullRange = true;
  if (colorSpace !== COLOR_SPACE_RGB) {
    fullRange = bits.read(1) === 1;
    if (hasSubsamplingBits) bits.read(3);
  } else if (hasSubsamplingBits) {
    bits.read(1);
  }
  const width = bits.read(16) + 1;
  const height = bits.read(16) + 1;
  if (bits.overrun) return null;
  const color = { matrix: MATRICES[colorSpace], fullRange };
  return { profile, bitDepth, width, height, colorSpace: color as VideoColorSpaceInit };
}

/** WebCodecs codec string. The level is the lowest from 4.0 up that allows the picture size. */
export function vp9CodecString({ profile, bitDepth, width, height }: Vp9KeyFrame): string {
  const pixels = width * height;
  const level = pixels <= 2_228_224 ? 40 : pixels <= 8_912_896 ? 50 : 60;
  return `vp09.0${profile}.${level}.${String(bitDepth).padStart(2, '0')}`;
}
