import { ByteSource, EncodedPacket, MediaDemuxer, MediaError } from './media-types';
import { Box } from './mp4-boxes';
import { readVideoFormat } from './mp4-codecs';
import { Mp4Demuxer } from './mp4-demuxer';
import { looksLikeMp4 } from './mp4-detect';
import {
  ExpectedPacket,
  TINY_AUDIO_PACKETS,
  TINY_MP4_BASE64,
  TINY_VIDEO_PACKETS,
} from './mp4-fixture';

const ORIGINAL = Uint8Array.from(atob(TINY_MP4_BASE64), (char) => char.charCodeAt(0));
const END = 2_000_000;

class MemorySource implements ByteSource {
  readonly reads: { offset: number; length: number }[] = [];
  constructor(private readonly bytes: Uint8Array) {}
  get size() {
    return this.bytes.length;
  }
  async read(offset: number, length: number, signal?: AbortSignal) {
    signal?.throwIfAborted();
    this.reads.push({ offset, length });
    return this.bytes.slice(offset, offset + length);
  }
}

const open = (bytes: Uint8Array) => Mp4Demuxer.open(new MemorySource(bytes));

async function collect(packets: AsyncIterable<EncodedPacket>): Promise<EncodedPacket[]> {
  const all: EncodedPacket[] = [];
  for await (const packet of packets) all.push(packet);
  return all;
}

async function times(demuxer: MediaDemuxer, kind: 'video' | 'audio', from: number, to: number) {
  return (await collect(demuxer.packets(kind, from, to))).map((packet) => packet.timestamp);
}

function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (const byte of data) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return b * 65536 + a;
}

/** Start of the box contents; `nth` counts from 0. */
function find(bytes: Uint8Array, type: string, nth = 0): number {
  for (let i = 0; i + 4 <= bytes.length; i++) {
    if (String.fromCharCode(...bytes.subarray(i, i + 4)) === type && nth-- === 0) return i + 4;
  }
  throw new Error(`No ${type} in the fixture`);
}

/** A copy of the fixture with some bytes replaced, starting `at` bytes into a box. */
function patched(type: string, nth: number, at: number, values: number[]): Uint8Array {
  const bytes = ORIGINAL.slice();
  bytes.set(values, find(bytes, type, nth) + at);
  return bytes;
}

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const uint32 = (value: number) => [24, 16, 8, 0].map((shift) => (value >>> shift) & 255);

function box(type: string, body: number[]): number[] {
  return [...uint32(body.length + 8), ...ascii(type), ...body];
}

function videoEntry(type: string, ...children: number[][]): Box {
  const fields = new Array<number>(78).fill(0);
  fields.splice(24, 4, 2, 208, 2, 64); // 720 x 576
  return { type, body: new DataView(Uint8Array.from([...fields, ...children.flat()]).buffer) };
}

describe('Mp4Demuxer', () => {
  it('describes both tracks', async () => {
    const demuxer = await open(ORIGINAL);

    expect(demuxer.container).toBe('mp4');
    expect(demuxer.duration).toBe(END);
    expect(demuxer.video).toMatchObject({ kind: 'video', width: 64, height: 48 });
    expect(demuxer.video.decoderConfig.codec).toBe('avc1.64000A');
    const avcC = demuxer.video.decoderConfig.description as Uint8Array;
    expect([...avcC.subarray(0, 4)]).toEqual([1, 0x64, 0, 0x0a]);
    expect(avcC).toHaveLength(45);
    expect(demuxer.audio).toEqual({
      kind: 'audio',
      sampleRate: 48000,
      channels: 1,
      decoderConfig: {
        codec: 'mp4a.40.2',
        sampleRate: 48000,
        numberOfChannels: 1,
        description: Uint8Array.of(0x11, 0x88, 0x56, 0xe5, 0),
      },
    });
  });

  it.each([
    ['video', TINY_VIDEO_PACKETS, 10240],
    ['audio', TINY_AUDIO_PACKETS, 48000],
  ] as const)('returns the same %s packets as ffprobe', async (kind, expected, timescale) => {
    const demuxer = await open(ORIGINAL);
    const packets = await collect(demuxer.packets(kind, 0, END));

    const actual = packets.map(({ timestamp, data, isKey }) => [
      timestamp,
      data.length,
      isKey,
      adler32(data),
    ]);
    const toMicros = ([time, ...rest]: ExpectedPacket) => [
      Math.round((time * 1e6) / timescale),
      ...rest,
    ];
    expect(actual).toEqual(expected.map(toMicros));
  });

  it('starts at the last key frame and ends with the frame that is shown', async () => {
    const demuxer = await open(ORIGINAL);

    // Key frames are at 0 and 1 s. Decode order is 0, 300, 100, 200 ms, ...
    expect(await times(demuxer, 'video', 0, 0)).toEqual([0]);
    expect(await times(demuxer, 'video', 50_000, 150_000)).toEqual([0, 300_000, 100_000]);
    expect((await times(demuxer, 'video', 999_999, 999_999))[0]).toBe(0);
    expect(await times(demuxer, 'video', 1_000_000, 1_000_000)).toEqual([1_000_000]);
    expect((await times(demuxer, 'video', 1_950_000, END))[0]).toBe(1_000_000);
  });

  it('returns the last group of frames when asked for a time after the end', async () => {
    const demuxer = await open(ORIGINAL);
    const result = await times(demuxer, 'video', 9_000_000, 9_500_000);
    expect(result).toHaveLength(10);
    expect(result[0]).toBe(1_000_000);
  });

  it('includes the hidden sound packet that the first audible one builds on', async () => {
    const demuxer = await open(ORIGINAL);
    expect(await times(demuxer, 'audio', 0, 30_000)).toEqual([-21_333, 0, 21_333]);
    expect(await times(demuxer, 'audio', 50_000, 70_000)).toEqual([42_667, 64_000]);
  });

  it('can read both tracks at the same time', async () => {
    const demuxer = await open(ORIGINAL);
    const [video, audio] = await Promise.all([
      collect(demuxer.packets('video', 0, END)),
      collect(demuxer.packets('audio', 0, END)),
    ]);
    expect([video.length, audio.length]).toEqual([20, 95]);
  });

  it('reads neighbouring packets together, and only when asked', async () => {
    const source = new MemorySource(ORIGINAL);
    const demuxer = await Mp4Demuxer.open(source);
    const opened = source.reads.length;
    const packets = demuxer.packets('video', 0, END);
    expect(source.reads).toHaveLength(opened);
    await collect(packets);
    expect(source.reads).toHaveLength(opened + 1);
  });

  it('does not read the media data to find an index at the end', async () => {
    const mediaSize = 3_000_000;
    const start = find(ORIGINAL, 'mdat') - 8;
    const moov = find(ORIGINAL, 'moov') - 8;
    const bytes = new Uint8Array(ORIGINAL.length + mediaSize);
    bytes.set(ORIGINAL.subarray(0, start));
    // The same file with a 64-bit box of padding before the media.
    bytes.set([0, 0, 0, 1, ...ascii('mdat'), 0, 0, 0, 0, ...uint32(mediaSize)], start);
    bytes.set(ORIGINAL.subarray(start), start + mediaSize);

    const source = new MemorySource(bytes);
    const demuxer = await Mp4Demuxer.open(source);
    expect(demuxer.duration).toBe(END);
    const total = source.reads.reduce((sum, read) => sum + read.length, 0);
    expect(total).toBeLessThan(ORIGINAL.length - moov + 3 * 4096);
  });

  it('stops when aborted', async () => {
    const demuxer = await open(ORIGINAL);
    const controller = new AbortController();
    const seen: number[] = [];
    const run = async () => {
      for await (const packet of demuxer.packets('video', 0, END, controller.signal)) {
        seen.push(packet.timestamp);
        controller.abort();
      }
    };
    await expect(run()).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen).toEqual([0]);
    await expect(
      Mp4Demuxer.open(new MemorySource(ORIGINAL), controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  describe('edit lists', () => {
    it('keeps frames before a later start, with negative times', async () => {
      // Start 0.5 s later than the original, which starts at 2048.
      const demuxer = await open(patched('elst', 0, 12, uint32(2048 + 5120)));
      const result = await times(demuxer, 'video', 0, 0);
      expect(result[0]).toBe(-500_000);
      expect(result).toContain(0);
    });

    it('ends where the edit ends', async () => {
      const demuxer = await open(patched('elst', 0, 8, uint32(1500)));
      const result = await times(demuxer, 'video', 0, END);
      expect(Math.max(...result)).toBe(1_400_000);
    });

    it('delays a track that starts with empty time', async () => {
      // The list has room for one entry, so the empty one takes the place of the normal one.
      const demuxer = await open(patched('elst', 1, 8, [...uint32(250), ...uint32(0xffffffff)]));
      expect((await times(demuxer, 'audio', 0, END))[0]).toBe(250_000);
    });

    it('refuses a changed playback rate', async () => {
      await expect(open(patched('elst', 0, 16, [0, 2]))).rejects.toMatchObject({
        code: 'unsupported',
      });
    });
  });

  describe('formats', () => {
    it.each([
      ['signalled first', [0x2b, 0x92, 0x08, 0, 0], 'mp4a.40.5', 44100, 2],
      ['signalled after the plain settings', [0x13, 0x90, 0x56, 0xe5, 0xa0], 'mp4a.40.5', 44100, 2],
      ['with parametric stereo', [0xeb, 0x8a, 0x08, 0, 0], 'mp4a.40.29', 44100, 2],
    ])('reads HE-AAC %s', async (_, config, codec, sampleRate, channels) => {
      const at = ORIGINAL.length - find(ORIGINAL, 'esds');
      const inEsds = ORIGINAL.slice(-at).findIndex(
        (byte, i, all) => byte === 0x11 && all[i + 1] === 0x88 && all[i + 2] === 0x56,
      );
      const demuxer = await open(patched('esds', 0, inEsds, config));
      expect(demuxer.audio).toMatchObject({ sampleRate, channels, decoderConfig: { codec } });
    });

    it('has no audio when the sound format is unknown', async () => {
      const demuxer = await open(patched('mp4a', 0, -4, ascii('ac-3')));
      expect(demuxer.audio).toBeNull();
      expect(await collect(demuxer.packets('audio', 0, END))).toEqual([]);
    });

    it('refuses an unknown video format', async () => {
      await expect(open(patched('stsd', 0, 12, ascii('mp4v')))).rejects.toMatchObject({
        code: 'unsupported',
        message: expect.stringContaining('mp4v'),
      });
    });

    it('builds HEVC, VP9 and AV1 codec strings', () => {
      const codec = (entry: Box) => readVideoFormat(entry)?.decoderConfig.codec;
      const main10 = [1, 2, 0x20, 0, 0, 0, 0xb0, 0, 0, 0, 0, 0, 153];
      const main = [1, 0x21, 0x60, 0, 0, 0, 0x90, 0, 0, 0, 0, 1, 93];
      expect(codec(videoEntry('hvc1', box('hvcC', main10)))).toBe('hvc1.2.4.L153.B0');
      expect(codec(videoEntry('hev1', box('hvcC', main)))).toBe('hev1.1.6.H93.90.0.0.0.0.1');
      const vpcC = [1, 0, 0, 0, 2, 41, 0xa2];
      expect(codec(videoEntry('vp09', box('vpcC', vpcC)))).toBe('vp09.02.41.10');
      expect(codec(videoEntry('av01', box('av1C', [0x81, 0x08, 0x4c, 0])))).toBe('av01.0.08M.10');
    });

    it('applies the pixel aspect to the width', () => {
      const vpcC = box('vpcC', [1, 0, 0, 0, 0, 30, 0x82]);
      const pasp = box('pasp', [...uint32(64), ...uint32(45)]);
      expect(readVideoFormat(videoEntry('vp09', vpcC, pasp))).toMatchObject({
        width: 1024,
        height: 576,
        decoderConfig: { codedWidth: 720, displayAspectWidth: 1024, displayAspectHeight: 576 },
      });
    });
  });

  describe('files it cannot read', () => {
    it.each([
      ['an index for fragments', patched('udta', 0, -4, ascii('mvex'))],
      ['a fragment before the index', patched('free', 0, -4, ascii('moof'))],
    ])('refuses a fragmented file with %s', async (_, bytes) => {
      await expect(open(bytes)).rejects.toMatchObject({
        name: 'MediaError',
        code: 'unsupported',
        message: expect.stringContaining('Fragmented'),
      });
    });

    it('reports a file that is cut off, wherever that is', async () => {
      for (let length = 0; length < ORIGINAL.length; length += 97) {
        await expect(open(ORIGINAL.slice(0, length))).rejects.toMatchObject({ code: 'corrupt' });
      }
    });

    it('reports media data outside the file', async () => {
      await expect(open(patched('stco', 0, 8, uint32(50_000_000)))).rejects.toMatchObject({
        code: 'corrupt',
      });
    });

    it('reports absurd counts without allocating for them', async () => {
      const huge = uint32(0xffffffff);
      for (const bytes of [
        patched('stsz', 0, 8, huge),
        patched('stsz', 0, 4, [...uint32(1), ...huge]),
        patched('stco', 0, 4, huge),
        patched('stts', 0, 4, huge),
      ]) {
        await expect(open(bytes)).rejects.toMatchObject({ code: 'corrupt' });
      }
    });

    it('survives any damaged byte in the index', async () => {
      const start = find(ORIGINAL, 'moov') - 8;
      const bytes = ORIGINAL.slice();
      for (let i = start; i < bytes.length; i++) {
        for (const value of [0, 0x7f, 0xff]) {
          bytes[i] = value;
          try {
            const demuxer = await open(bytes);
            await collect(demuxer.packets('video', 0, END));
            await collect(demuxer.packets('audio', 0, END));
          } catch (error) {
            if (!(error instanceof MediaError)) throw error;
          }
        }
        bytes[i] = ORIGINAL[i];
      }
    });
  });
});

describe('looksLikeMp4', () => {
  it('recognises MP4 and MOV', () => {
    expect(looksLikeMp4(ORIGINAL.subarray(0, 8))).toBe(true);
    expect(looksLikeMp4(Uint8Array.from([0, 0, 0, 8, ...ascii('wide')]))).toBe(true);
  });

  it('rejects other data', () => {
    expect(looksLikeMp4(Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4))).toBe(false);
    expect(looksLikeMp4(ORIGINAL.subarray(0, 7))).toBe(false);
  });
});
