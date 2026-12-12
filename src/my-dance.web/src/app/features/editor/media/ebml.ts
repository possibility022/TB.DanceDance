/** Reading and writing of EBML, the binary format underneath WebM. */
import { MediaError } from './media-types';

/** Size of an element whose writer did not know it (live recordings). */
export const UNKNOWN_SIZE = -1;

/** Longest id (4) plus longest size (8). */
export const MAX_HEADER_SIZE = 12;

export const EbmlId = {
  Void: 0xec,
  Crc32: 0xbf,
  Header: 0x1a45dfa3,
  Version: 0x4286,
  ReadVersion: 0x42f7,
  MaxIdLength: 0x42f2,
  MaxSizeLength: 0x42f3,
  DocType: 0x4282,
  DocTypeVersion: 0x4287,
  DocTypeReadVersion: 0x4285,

  Segment: 0x18538067,
  SeekHead: 0x114d9b74,
  Seek: 0x4dbb,
  SeekId: 0x53ab,
  SeekPosition: 0x53ac,

  Info: 0x1549a966,
  TimestampScale: 0x2ad7b1,
  Duration: 0x4489,
  DateUtc: 0x4461,
  MuxingApp: 0x4d80,
  WritingApp: 0x5741,

  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackNumber: 0xd7,
  TrackUid: 0x73c5,
  TrackType: 0x83,
  FlagLacing: 0x9c,
  DefaultDuration: 0x23e383,
  Language: 0x22b59c,
  CodecId: 0x86,
  CodecPrivate: 0x63a2,
  CodecDelay: 0x56aa,
  SeekPreRoll: 0x56bb,
  ContentEncodings: 0x6d80,
  Video: 0xe0,
  PixelWidth: 0xb0,
  PixelHeight: 0xba,
  PixelCropBottom: 0x54aa,
  PixelCropTop: 0x54bb,
  PixelCropLeft: 0x54cc,
  PixelCropRight: 0x54dd,
  DisplayWidth: 0x54b0,
  DisplayHeight: 0x54ba,
  DisplayUnit: 0x54b2,
  Colour: 0x55b0,
  MatrixCoefficients: 0x55b1,
  ColourRange: 0x55b9,
  TransferCharacteristics: 0x55ba,
  ColourPrimaries: 0x55bb,
  MasteringMetadata: 0x55d0,
  Audio: 0xe1,
  SamplingFrequency: 0xb5,
  Channels: 0x9f,

  Cluster: 0x1f43b675,
  ClusterTimestamp: 0xe7,
  SimpleBlock: 0xa3,
  BlockGroup: 0xa0,
  Block: 0xa1,
  BlockDuration: 0x9b,
  ReferenceBlock: 0xfb,
  DiscardPadding: 0x75a2,

  Cues: 0x1c53bb6b,
  CuePoint: 0xbb,
  CueTime: 0xb3,
  CueTrackPositions: 0xb7,
  CueTrack: 0xf7,
  CueClusterPosition: 0xf1,

  Tags: 0x1254c367,
  Tag: 0x7373,
  Targets: 0x63c0,
  TagTrackUid: 0x63c5,
  SimpleTag: 0x67c8,
  TagName: 0x45a3,
  TagString: 0x4487,

  Chapters: 0x1043a770,
  Attachments: 0x1941a469,
} as const;

export interface ElementHeader {
  readonly id: number;
  /** Bytes taken by the id and the size. */
  readonly headerSize: number;
  /** Payload size, or UNKNOWN_SIZE. */
  readonly size: number;
}

export interface Vint {
  readonly value: number;
  readonly length: number;
}

export function corrupt(message: string): MediaError {
  return new MediaError('corrupt', message);
}

function vintLength(bytes: Uint8Array, pos: number, maxLength: number): number {
  // clz32 counts 24 extra zeros for a single byte.
  const length = pos < bytes.length ? Math.clz32(bytes[pos]) - 23 : 0;
  if (length < 1 || length > maxLength || pos + length > bytes.length) {
    throw corrupt('Invalid or cut off EBML number');
  }
  return length;
}

/** Element ids keep their length marker, unlike sizes. */
export function readId(bytes: Uint8Array, pos: number): Vint {
  const length = vintLength(bytes, pos, 4);
  return { value: readUint(bytes.subarray(pos, pos + length)), length };
}

/** Reads a variable-length number; all value bits set means UNKNOWN_SIZE. */
export function readVint(bytes: Uint8Array, pos: number): Vint {
  const length = vintLength(bytes, pos, 8);
  const marker = 0x80 >> (length - 1);
  let value = bytes[pos] & (marker - 1);
  let allOnes = value === marker - 1;
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[pos + i];
    allOnes &&= bytes[pos + i] === 0xff;
  }
  if (allOnes) return { value: UNKNOWN_SIZE, length };
  if (value > Number.MAX_SAFE_INTEGER) throw corrupt('EBML number out of range');
  return { value, length };
}

export function readHeader(bytes: Uint8Array, pos: number): ElementHeader {
  const id = readId(bytes, pos);
  const size = readVint(bytes, pos + id.length);
  return { id: id.value, headerSize: id.length + size.length, size: size.value };
}

/** 64-bit ids lose their lowest bits, so do not compare UIDs read with this. */
export function readUint(data: Uint8Array): number {
  if (data.length > 8) throw corrupt('EBML integer too long');
  let value = 0;
  for (const byte of data) value = value * 256 + byte;
  return value;
}

export function readFloat(data: Uint8Array): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length === 0) return 0;
  if (data.length === 4) return view.getFloat32(0);
  if (data.length === 8) return view.getFloat64(0);
  throw corrupt('Invalid EBML float');
}

export function readString(data: Uint8Array): string {
  const end = data.indexOf(0);
  return new TextDecoder().decode(end < 0 ? data : data.subarray(0, end));
}

/** Child elements of a fully loaded parent. */
export function* children(parent: Uint8Array): Generator<{ id: number; data: Uint8Array }> {
  let pos = 0;
  while (pos < parent.length) {
    const { id, headerSize, size } = readHeader(parent, pos);
    const start = pos + headerSize;
    if (size === UNKNOWN_SIZE || start + size > parent.length) {
      throw corrupt('EBML element is larger than its parent');
    }
    yield { id, data: parent.subarray(start, start + size) };
    pos = start + size;
  }
}

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let pos = 0;
  for (const part of parts) {
    result.set(part, pos);
    pos += part.length;
  }
  return result;
}

export function encodeUint(value: number, length = 0): Uint8Array {
  const bytes: number[] = [];
  do {
    bytes.unshift(value % 256);
    value = Math.floor(value / 256);
  } while (value > 0 || bytes.length < length);
  return Uint8Array.from(bytes);
}

/** Uses as few bytes as possible unless `length` is given. */
export function encodeSize(size: number, length?: number): Uint8Array {
  if (size === UNKNOWN_SIZE) {
    const bytes = new Uint8Array(length ?? 8).fill(0xff);
    bytes[0] = 0xff >> (bytes.length - 1);
    return bytes;
  }
  // The largest value of every length is reserved for "unknown".
  let needed = 1;
  while (size >= 2 ** (7 * needed) - 1) needed++;
  const bytes = encodeUint(size, Math.max(needed, length ?? 0));
  if (bytes.length > 8 || (length !== undefined && needed > length)) {
    throw new RangeError(`${size} does not fit in an EBML size`);
  }
  bytes[0] |= 0x80 >> (bytes.length - 1);
  return bytes;
}

export function element(id: number, ...content: readonly Uint8Array[]): Uint8Array {
  const size = content.reduce((sum, part) => sum + part.length, 0);
  return concat([encodeUint(id), encodeSize(size), ...content]);
}

export function uintElement(id: number, value: number, length?: number): Uint8Array {
  return element(id, encodeUint(value, length));
}

export function floatElement(id: number, value: number): Uint8Array {
  const data = new Uint8Array(8);
  new DataView(data.buffer).setFloat64(0, value);
  return element(id, data);
}

export function stringElement(id: number, value: string): Uint8Array {
  return element(id, new TextEncoder().encode(value));
}
