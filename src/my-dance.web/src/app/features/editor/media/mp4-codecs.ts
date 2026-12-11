import { AudioTrackInfo, VideoTrackInfo } from './media-types';
import { Box, bytesOf, corrupt, findBox } from './mp4-boxes';

const VIDEO_ENTRY_BYTES = 78;
const AUDIO_ENTRY_BYTES = 28;

const AAC_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];
/** Channel count for each AAC channel configuration; 0 means "not given here". */
const AAC_CHANNELS = [0, 1, 2, 3, 4, 5, 6, 8, 0, 0, 0, 7, 8, 24, 8];

const hex = (value: number) => value.toString(16).toUpperCase();
const hexByte = (value: number) => hex(value).padStart(2, '0');
const twoDigits = (value: number) => value.toString().padStart(2, '0');

/** Null when the codec is not one we know. */
export function readVideoFormat({ type, body }: Box): VideoTrackInfo | null {
  const codecConfig = readVideoCodec(type, body);
  if (!codecConfig) return null;

  const codedWidth = body.getUint16(24);
  const codedHeight = body.getUint16(26);
  if (!codedWidth || !codedHeight) throw corrupt('the picture size is missing');

  const pixelAspect = readPixelAspect(body);
  const width = Math.max(1, Math.round(codedWidth * pixelAspect));
  const aspect =
    pixelAspect === 1 ? {} : { displayAspectWidth: width, displayAspectHeight: codedHeight };
  return {
    kind: 'video',
    width,
    height: codedHeight,
    decoderConfig: { ...codecConfig, codedWidth, codedHeight, ...aspect },
  };
}

function readVideoCodec(type: string, entry: DataView): VideoDecoderConfig | null {
  const configBox = (name: string) => {
    const box = findBox(entry, name, VIDEO_ENTRY_BYTES);
    if (!box) throw corrupt(`the '${name}' part is missing`);
    return box;
  };
  switch (type) {
    case 'avc1':
    case 'avc3': {
      const avcC = configBox('avcC');
      const profile = [1, 2, 3].map((i) => hexByte(avcC.getUint8(i))).join('');
      return { codec: `${type}.${profile}`, description: bytesOf(avcC).slice() };
    }
    case 'hvc1':
    case 'hev1': {
      const hvcC = configBox('hvcC');
      return { codec: `${type}.${hevcProfile(hvcC)}`, description: bytesOf(hvcC).slice() };
    }
    case 'vp09': {
      const vpcC = configBox('vpcC');
      const bitDepth = vpcC.getUint8(6) >> 4;
      const numbers = [vpcC.getUint8(4), vpcC.getUint8(5), bitDepth];
      return { codec: `vp09.${numbers.map(twoDigits).join('.')}` };
    }
    case 'av01': {
      const av1C = configBox('av1C');
      const profileAndLevel = av1C.getUint8(1);
      const flags = av1C.getUint8(2);
      const tier = flags & 0x80 ? 'H' : 'M';
      const bitDepth = flags & 0x40 ? (flags & 0x20 ? 12 : 10) : 8;
      const level = twoDigits(profileAndLevel & 0x1f);
      return { codec: `av01.${profileAndLevel >> 5}.${level}${tier}.${twoDigits(bitDepth)}` };
    }
    default:
      return null;
  }
}

/** The part of the codec string after "hvc1.", as defined in ISO/IEC 14496-15 annex E. */
function hevcProfile(hvcC: DataView): string {
  const first = hvcC.getUint8(1);
  const space = ['', 'A', 'B', 'C'][first >> 6];
  const tier = first & 0x20 ? 'H' : 'L';

  // The compatibility flags are written with their bits in reverse order.
  const flags = hvcC.getUint32(2);
  let reversed = 0;
  for (let bit = 0; bit < 32; bit++) {
    if (flags & (1 << bit)) reversed += 2 ** (31 - bit);
  }

  const constraints = [6, 7, 8, 9, 10, 11].map((i) => hvcC.getUint8(i));
  while (constraints.at(-1) === 0) constraints.pop();

  return [
    `${space}${first & 0x1f}`,
    hex(reversed),
    `${tier}${hvcC.getUint8(12)}`,
    ...constraints.map(hex),
  ].join('.');
}

function readPixelAspect(entry: DataView): number {
  const pasp = findBox(entry, 'pasp', VIDEO_ENTRY_BYTES);
  if (!pasp) return 1;
  const ratio = pasp.getUint32(0) / pasp.getUint32(4);
  // Zeros and nonsense values do occur; square pixels are the safe guess.
  return ratio > 0.1 && ratio < 10 ? ratio : 1;
}

/** Null when the codec is not one we know. `stsdVersion` decides how QuickTime's extra fields are read. */
export function readAudioFormat({ type, body }: Box, stsdVersion: number): AudioTrackInfo | null {
  if (type !== 'mp4a' && type !== 'Opus') return null;
  // QuickTime sound descriptions version 1 and 2 have more fields before the child boxes.
  const extra = stsdVersion === 0 ? ([0, 16, 36][body.getUint16(8)] ?? 0) : 0;
  const childrenStart = AUDIO_ENTRY_BYTES + extra;
  const channels = extra === 36 ? body.getUint32(40) : body.getUint16(16);

  if (type === 'Opus') {
    const dOps = findBox(body, 'dOps', childrenStart);
    return dOps && readOpus(dOps);
  }
  const wave = findBox(body, 'wave', childrenStart);
  const esds = findBox(body, 'esds', childrenStart) ?? (wave && findBox(wave, 'esds'));
  const config = esds && readAacConfig(esds);
  return config && readAac(config, channels);
}

function audioTrack(
  codec: string,
  sampleRate: number,
  channels: number,
  description: Uint8Array<ArrayBuffer>,
): AudioTrackInfo {
  if (!sampleRate || !channels) throw corrupt('the sound format is invalid');
  const decoderConfig = { codec, sampleRate, numberOfChannels: channels, description };
  return { kind: 'audio', sampleRate, channels, decoderConfig };
}

/**
 * WebCodecs wants the header used in Ogg and WebM, which holds the same fields as little-endian. Its pre-skip stays
 * zero: the edit list already accounts for it, and a decoder would drop those samples again after every seek.
 */
function readOpus(dOps: DataView): AudioTrackInfo {
  const channels = dOps.getUint8(1);
  const head = new Uint8Array(8 + dOps.byteLength);
  head.set(new TextEncoder().encode('OpusHead'));
  head.set(bytesOf(dOps), 8);
  const view = new DataView(head.buffer);
  view.setUint8(8, 1);
  view.setUint16(10, 0, true);
  view.setUint32(12, dOps.getUint32(4), true);
  view.setInt16(16, dOps.getInt16(8), true);
  return audioTrack('opus', 48000, channels, head);
}

/** Finds the AudioSpecificConfig; null when the track holds something other than AAC (MP3, for example). */
function readAacConfig(esds: DataView): Uint8Array<ArrayBuffer> | null {
  let offset = 4;
  const openDescriptor = (tag: number): number => {
    if (esds.getUint8(offset++) !== tag) throw corrupt('the sound format is invalid');
    let length = 0;
    for (let i = 0; i < 4; i++) {
      const byte = esds.getUint8(offset++);
      length = length * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) break;
    }
    return length;
  };

  openDescriptor(3);
  const flags = esds.getUint8(offset + 2);
  offset += 3;
  if (flags & 0x80) offset += 2;
  if (flags & 0x40) offset += 1 + esds.getUint8(offset);
  if (flags & 0x20) offset += 2;

  openDescriptor(4);
  const objectType = esds.getUint8(offset);
  const isAac = objectType === 0x40 || (objectType >= 0x66 && objectType <= 0x68);
  if (!isAac) return null;
  offset += 13;

  const length = openDescriptor(5);
  const config = bytesOf(esds, offset).slice(0, length);
  if (config.length < Math.max(length, 2)) throw corrupt('the sound format is invalid');
  return config;
}

function readAac(config: Uint8Array<ArrayBuffer>, entryChannels: number): AudioTrackInfo {
  let position = 0;
  const bitsLeft = () => config.length * 8 - position;
  const read = (count: number): number => {
    if (count > bitsLeft()) throw corrupt('the sound format is invalid');
    let value = 0;
    for (let i = 0; i < count; i++, position++) {
      value = value * 2 + ((config[position >> 3] >> (7 - (position & 7))) & 1);
    }
    return value;
  };
  const readObjectType = () => {
    const type = read(5);
    return type === 31 ? 32 + read(6) : type;
  };
  const readRate = () => {
    const index = read(4);
    return index === 15 ? read(24) : AAC_RATES[index];
  };

  let objectType = readObjectType();
  let sampleRate = readRate();
  const channelConfig = read(4);

  // HE-AAC: the decoder puts out the extension's rate, and stereo when parametric stereo (29) is used.
  if (objectType === 5 || objectType === 29) {
    sampleRate = readRate();
  } else if (objectType === 2 && channelConfig !== 0) {
    // HE-AAC can also be announced after the plain AAC settings, so that old players still work.
    read(1);
    if (read(1)) read(14);
    read(1);
    if (bitsLeft() >= 16 && read(11) === 0x2b7 && readObjectType() === 5 && read(1)) {
      objectType = 5;
      sampleRate = readRate();
      if (bitsLeft() >= 12 && read(11) === 0x548 && read(1)) objectType = 29;
    }
  }

  const channels = objectType === 29 ? 2 : AAC_CHANNELS[channelConfig] || entryChannels;
  return audioTrack(`mp4a.40.${objectType}`, sampleRate, channels, config);
}
