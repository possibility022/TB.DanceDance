import { ByteSource, MediaError } from './media-types';

/** Enough for tens of hours of video; more means a damaged size field. */
const MAX_MOOV_BYTES = 128 * 1024 * 1024;
const MAX_TOP_LEVEL_BOXES = 1000;
const PROBE_BYTES = 4096;

export function corrupt(detail: string): MediaError {
  return new MediaError('corrupt', `This MP4 file is damaged: ${detail}.`);
}

export function unsupported(message: string): MediaError {
  return new MediaError('unsupported', message);
}

export function fragmented(): MediaError {
  return unsupported('Fragmented MP4 files are not supported.');
}

export interface Box {
  readonly type: string;
  /** Contents without the header. Reading outside it throws a RangeError. */
  readonly body: DataView;
}

interface BoxHeader {
  readonly type: string;
  readonly headerSize: number;
  /** Whole box including the header; 0 when it runs to the end of its parent. */
  readonly size: number;
}

export function uint64(view: DataView, offset: number): number {
  return view.getUint32(offset) * 2 ** 32 + view.getUint32(offset + 4);
}

export function bytesOf(view: DataView, from = 0): Uint8Array {
  if (from > view.byteLength) throw new RangeError('Outside the box');
  return new Uint8Array(view.buffer, view.byteOffset + from, view.byteLength - from);
}

export function fourCc(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function readHeader(view: DataView, offset: number): BoxHeader {
  const shortSize = view.getUint32(offset);
  const type = fourCc(view, offset + 4);
  const headerSize = shortSize === 1 ? 16 : 8;
  const size = shortSize === 1 ? uint64(view, offset + 8) : shortSize;
  if (size !== 0 && size < headerSize) throw corrupt(`the '${type}' part has an impossible size`);
  return { type, headerSize, size };
}

/** Boxes inside `parent`, starting `from` bytes into it. */
export function* boxesIn(parent: DataView, from = 0): Generator<Box> {
  let offset = from;
  // QuickTime may end a list with four zero bytes, too short to be a box.
  while (offset + 8 <= parent.byteLength) {
    const { type, headerSize, size } = readHeader(parent, offset);
    const end = size === 0 ? parent.byteLength : offset + size;
    if (end > parent.byteLength) throw corrupt(`the '${type}' part is cut off`);
    const start = offset + headerSize;
    yield { type, body: new DataView(parent.buffer, parent.byteOffset + start, end - start) };
    offset = end;
  }
}

export function findBox(parent: DataView, type: string, from = 0): DataView | null {
  for (const box of boxesIn(parent, from)) {
    if (box.type === type) return box.body;
  }
  return null;
}

export function requireBox(parent: DataView, type: string): DataView {
  const body = findBox(parent, type);
  if (!body) throw corrupt(`the '${type}' part is missing`);
  return body;
}

/** Reads the index box. It may come before or after the media data, which is skipped without reading it. */
export async function readMoov(source: ByteSource, signal?: AbortSignal): Promise<DataView> {
  let offset = 0;
  let probe = new Uint8Array();
  let probeStart = 0;

  for (let i = 0; i < MAX_TOP_LEVEL_BOXES && offset + 8 <= source.size; i++) {
    if (offset + 16 > probeStart + probe.length) {
      signal?.throwIfAborted();
      probe = new Uint8Array(await source.read(offset, PROBE_BYTES, signal));
      probeStart = offset;
    }
    const view = new DataView(probe.buffer, probe.byteOffset, probe.byteLength);
    const header = readHeader(view, offset - probeStart);
    if (header.type === 'moof' || header.type === 'styp') throw fragmented();

    const end = header.size === 0 ? source.size : offset + header.size;
    if (end > source.size) throw corrupt('it is cut off');
    if (header.type === 'moov') {
      const start = offset + header.headerSize;
      const length = end - start;
      if (length > MAX_MOOV_BYTES) throw corrupt('its index is too large');
      signal?.throwIfAborted();
      const bytes = await source.read(start, length, signal);
      if (bytes.length < length) throw corrupt('it is cut off');
      return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }
    offset = end;
  }
  throw corrupt('it has no index');
}
