import { EbmlId, children, concat, element, readUint, uintElement } from './ebml';

// WebM numbers colours as in ITU-T H.273. Only what WebCodecs has a name for is listed; TypeScript
// does not know the newer names yet.
const MATRICES: Readonly<Record<number, string>> = {
  0: 'rgb',
  1: 'bt709',
  5: 'bt470bg',
  6: 'smpte170m',
  9: 'bt2020-ncl',
};
const PRIMARIES: Readonly<Record<number, string>> = {
  1: 'bt709',
  5: 'bt470bg',
  6: 'smpte170m',
  9: 'bt2020',
  12: 'smpte432',
};
const TRANSFERS: Readonly<Record<number, string>> = {
  1: 'bt709',
  6: 'smpte170m',
  8: 'linear',
  13: 'iec61966-2-1',
  // The curves of BT.2020 without HDR are the one of BT.709.
  14: 'bt709',
  15: 'bt709',
  16: 'pq',
  18: 'hlg',
};
const LIMITED_RANGE = 1;
const FULL_RANGE = 2;

/** The Colour element of a video track. Values that are missing or unknown are left out. */
export function readColour(data: Uint8Array): VideoColorSpaceInit {
  const fields = new Map<number, number>();
  for (const { id, data: value } of children(data)) {
    if (id === EbmlId.MasteringMetadata) continue;
    fields.set(id, readUint(value));
  }
  const range = fields.get(EbmlId.ColourRange);
  const color = {
    matrix: MATRICES[fields.get(EbmlId.MatrixCoefficients) ?? -1],
    primaries: PRIMARIES[fields.get(EbmlId.ColourPrimaries) ?? -1],
    transfer: TRANSFERS[fields.get(EbmlId.TransferCharacteristics) ?? -1],
    fullRange: range === LIMITED_RANGE || range === FULL_RANGE ? range === FULL_RANGE : undefined,
  };
  return color as VideoColorSpaceInit;
}

/** Empty when nothing is known. */
export function colourElement(color: VideoColorSpaceInit): Uint8Array {
  const fields: Uint8Array[] = [];
  const add = (id: number, names: Readonly<Record<number, string>>, name?: string | null) => {
    const code = Object.keys(names).find((key) => names[Number(key)] === name);
    if (code !== undefined) fields.push(uintElement(id, Number(code)));
  };
  add(EbmlId.MatrixCoefficients, MATRICES, color.matrix);
  if (typeof color.fullRange === 'boolean') {
    fields.push(uintElement(EbmlId.ColourRange, color.fullRange ? FULL_RANGE : LIMITED_RANGE));
  }
  add(EbmlId.TransferCharacteristics, TRANSFERS, color.transfer);
  add(EbmlId.ColourPrimaries, PRIMARIES, color.primaries);
  return fields.length > 0 ? element(EbmlId.Colour, concat(fields)) : new Uint8Array(0);
}

/**
 * Fills the gaps the way <video> does, because VideoDecoder does not look into the video itself and
 * takes everything for BT.709. Without any information VP8 and VP9 are BT.601, at every size.
 */
export function completeColorSpace(
  container: VideoColorSpaceInit,
  stream: VideoColorSpaceInit = {},
): VideoColorSpaceInit {
  const matrix: string = container.matrix ?? stream.matrix ?? 'smpte170m';
  const family = matrix === 'bt2020-ncl' ? 'bt2020' : matrix === 'bt709' ? 'bt709' : 'smpte170m';
  const color = {
    matrix,
    primaries: container.primaries ?? family,
    transfer: container.transfer ?? (family === 'bt2020' ? 'bt709' : family),
    // A container that gives the matrix but no range means limited, whatever the stream says.
    fullRange: container.fullRange ?? (!container.matrix && stream.fullRange === true),
  };
  return color as VideoColorSpaceInit;
}
