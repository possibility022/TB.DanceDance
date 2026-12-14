import { EbmlId, children, corrupt, readUint, readVint } from './ebml';

/** One WebM block: usually one frame, several when the writer used lacing. Times are in file units. */
export interface Block {
  readonly relativeTime: number;
  readonly isKey: boolean;
  readonly duration: number | null;
  readonly frames: readonly Uint8Array[];
}

/** Null when the block belongs to another track. */
export function parseBlock(data: Uint8Array, track: number): Block | null {
  const { value, length } = readVint(data, 0);
  if (value !== track) return null;
  if (data.length < length + 3) throw corrupt('WebM block is too short');
  const flags = data[length + 2];
  return {
    relativeTime: ((data[length] << 24) | (data[length + 1] << 16)) >> 16,
    isKey: (flags & 0x80) !== 0,
    duration: null,
    frames: splitLaces(data.subarray(length + 3), (flags >> 1) & 3),
  };
}

export function parseBlockGroup(data: Uint8Array, track: number): Block | null {
  let block: Block | null = null;
  let duration: number | null = null;
  let isKey = true;
  for (const child of children(data)) {
    if (child.id === EbmlId.Block) block = parseBlock(child.data, track);
    if (child.id === EbmlId.BlockDuration) duration = readUint(child.data);
    if (child.id === EbmlId.ReferenceBlock) isKey = false;
  }
  return block && { ...block, duration, isKey };
}

function splitLaces(data: Uint8Array, lacing: number): Uint8Array[] {
  const NONE = 0;
  const XIPH = 1;
  const FIXED = 2;
  if (lacing === NONE) return [data];
  if (data.length === 0) throw corrupt('WebM block is too short');

  const count = data[0] + 1;
  let pos = 1;
  const sizes: number[] = [];
  if (lacing === FIXED) {
    sizes.push(...Array<number>(count - 1).fill(Math.floor((data.length - 1) / count)));
    if ((data.length - 1) % count !== 0) throw corrupt('Invalid WebM lacing');
  } else if (lacing === XIPH) {
    while (sizes.length < count - 1) {
      let size = 0;
      let byte: number;
      do {
        if (pos >= data.length) throw corrupt('Invalid WebM lacing');
        byte = data[pos++];
        size += byte;
      } while (byte === 255);
      sizes.push(size);
    }
  } else {
    while (sizes.length < count - 1) {
      const { value, length } = readVint(data, pos);
      pos += length;
      // After the first one, sizes are differences, stored with an offset to allow negative ones.
      const previous = sizes.at(-1);
      sizes.push(previous === undefined ? value : previous + value - (2 ** (7 * length - 1) - 1));
    }
  }

  const frames = sizes.map((size) => {
    if (size < 0 || pos + size > data.length) throw corrupt('Invalid WebM lacing');
    const frame = data.subarray(pos, pos + size);
    pos += size;
    return frame;
  });
  frames.push(data.subarray(pos));
  return frames;
}
