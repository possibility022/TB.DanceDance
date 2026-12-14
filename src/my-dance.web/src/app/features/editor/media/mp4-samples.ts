import { corrupt, findBox, requireBox, uint64, unsupported } from './mp4-boxes';

/** About 58 hours of AAC; more means a damaged count. */
const MAX_SAMPLES = 10_000_000;
const MAX_SAMPLE_BYTES = 64 * 1024 * 1024;

/** One entry per sample in decode order. Plain arrays of numbers, so an hour of video stays at a few MB. */
export interface SampleTable {
  readonly count: number;
  readonly offsets: Float64Array;
  readonly sizes: Uint32Array;
  /** Presentation times and durations in microseconds. */
  readonly timestamps: Float64Array;
  readonly durations: Float64Array;
  readonly keys: Uint8Array;
}

export interface Timing {
  readonly timescale: number;
  /** Media time, in the track's timescale, where the presentation starts. */
  readonly start: number;
  /** Empty time before the track starts, in microseconds. */
  readonly delay: number;
}

export function readSampleTable(stbl: DataView, timing: Timing, fileSize: number): SampleTable {
  const sizes = readSizes(stbl, fileSize);
  const count = sizes.length;

  const deltas = new Uint32Array(count);
  expandRuns(requireBox(stbl, 'stts'), deltas);
  const compositionOffsets = new Int32Array(count);
  const ctts = findBox(stbl, 'ctts');
  // Read as signed in version 0 too: some writers put negative offsets there.
  if (ctts) expandRuns(ctts, compositionOffsets);

  const toMicros = 1e6 / timing.timescale;
  const timestamps = new Float64Array(count);
  const durations = new Float64Array(count);
  let decodeTime = 0;
  for (let i = 0; i < count; i++) {
    const time = decodeTime + compositionOffsets[i] - timing.start;
    // "+ 0" turns -0 into 0.
    timestamps[i] = Math.round(timing.delay + time * toMicros) + 0;
    durations[i] = Math.round(deltas[i] * toMicros);
    decodeTime += deltas[i];
  }

  return {
    count,
    offsets: readOffsets(stbl, sizes, fileSize),
    sizes,
    timestamps,
    durations,
    keys: readKeys(stbl, count),
  };
}

/** Entry count of a table, checked against the box so that a damaged count cannot cause a huge allocation. */
function entryCount(table: DataView, countAt: number, entryBits: number): number {
  const count = table.getUint32(countAt);
  if (((table.byteLength - countAt - 4) * 8) / entryBits < count)
    throw corrupt('a table is cut off');
  return count;
}

function readSizes(stbl: DataView, fileSize: number): Uint32Array {
  const stsz = findBox(stbl, 'stsz');
  const table = stsz ?? requireBox(stbl, 'stz2');
  const fixedSize = stsz ? stsz.getUint32(4) : 0;
  const bits = stsz ? 32 : table.getUint8(7);
  if (![4, 8, 16, 32].includes(bits)) throw corrupt('the table of sizes is invalid');

  const count = fixedSize ? table.getUint32(8) : entryCount(table, 8, bits);
  if (count > MAX_SAMPLES || fixedSize * count > fileSize) {
    throw corrupt('it claims too many samples');
  }

  const sizes = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    if (fixedSize) sizes[i] = fixedSize;
    else if (bits === 32) sizes[i] = table.getUint32(12 + i * 4);
    else if (bits === 16) sizes[i] = table.getUint16(12 + i * 2);
    else if (bits === 8) sizes[i] = table.getUint8(12 + i);
    else sizes[i] = (table.getUint8(12 + (i >> 1)) >> (i % 2 ? 0 : 4)) & 15;
    if (sizes[i] > MAX_SAMPLE_BYTES) throw corrupt('a sample is too large');
  }
  return sizes;
}

/** Fills `target` from a table of (number of samples, value) pairs. */
function expandRuns(table: DataView, target: Uint32Array | Int32Array): void {
  const runs = entryCount(table, 4, 64);
  let sample = 0;
  for (let run = 0; run < runs && sample < target.length; run++) {
    const end = sample + table.getUint32(8 + run * 8);
    target.fill(table.getUint32(12 + run * 8), sample, end);
    sample = end;
  }
  if (sample < target.length) throw corrupt('the table of times is too short');
}

function readOffsets(stbl: DataView, sizes: Uint32Array, fileSize: number): Float64Array {
  const stco = findBox(stbl, 'stco');
  const chunkTable = stco ?? requireBox(stbl, 'co64');
  const chunks = entryCount(chunkTable, 4, stco ? 32 : 64);
  const stsc = requireBox(stbl, 'stsc');
  const runs = entryCount(stsc, 4, 96);
  if (runs === 0) throw corrupt('the table of chunks is empty');

  const offsets = new Float64Array(sizes.length);
  let sample = 0;
  let run = 0;
  for (let chunk = 0; chunk < chunks && sample < sizes.length; chunk++) {
    while (run + 1 < runs && stsc.getUint32(8 + (run + 1) * 12) <= chunk + 1) run++;
    const chunkEnd = Math.min(sizes.length, sample + stsc.getUint32(12 + run * 12));
    let offset = stco ? stco.getUint32(8 + chunk * 4) : uint64(chunkTable, 8 + chunk * 8);
    for (; sample < chunkEnd; sample++) {
      offsets[sample] = offset;
      offset += sizes[sample];
    }
    if (offset > fileSize) throw corrupt('it is cut off');
  }
  if (sample < sizes.length) throw corrupt('the table of chunks is too short');
  return offsets;
}

function readKeys(stbl: DataView, count: number): Uint8Array {
  const keys = new Uint8Array(count);
  const stss = findBox(stbl, 'stss');
  // Without this table every sample can be decoded on its own.
  if (!stss) return keys.fill(1);

  const entries = entryCount(stss, 4, 32);
  for (let i = 0; i < entries; i++) {
    const sample = stss.getUint32(8 + i * 4) - 1;
    if (sample < count) keys[sample] = 1;
  }
  if (!keys.includes(1)) throw unsupported('This video has no key frames, so it cannot be edited.');
  return keys;
}

/** Which of the sample descriptions the samples use. */
export function usedDescription(stbl: DataView, descriptions: number): number {
  if (descriptions <= 1) return 0;
  const stsc = requireBox(stbl, 'stsc');
  const runs = entryCount(stsc, 4, 96);
  const used = new Set<number>();
  for (let run = 0; run < runs; run++) used.add(stsc.getUint32(16 + run * 12));
  if (used.size > 1) {
    throw unsupported('Files whose video or sound format changes midway are not supported.');
  }
  const [first = 1] = used;
  return first - 1;
}
