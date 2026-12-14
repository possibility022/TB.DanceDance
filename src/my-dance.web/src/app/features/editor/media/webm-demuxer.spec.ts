import { describe, expect, it } from 'vitest';
import { BlobByteSource } from './byte-source';
import {
  EbmlId,
  UNKNOWN_SIZE,
  concat,
  element,
  encodeSize,
  encodeUint,
  floatElement,
  stringElement,
  uintElement,
} from './ebml';
import { ByteSource, EncodedPacket, MediaDemuxer } from './media-types';
import { WebmDemuxer } from './webm-demuxer';
import { tinyAudioPackets, tinyVideoPackets, tinyWebm } from './webm-fixture';

const VIDEO = 1;
const AUDIO = 2;
const CLUSTER_ID = encodeUint(EbmlId.Cluster);

function open(file: Uint8Array): Promise<MediaDemuxer> {
  return WebmDemuxer.open(new BlobByteSource(new Blob([file as BlobPart])));
}

async function collect(packets: AsyncIterable<EncodedPacket>): Promise<EncodedPacket[]> {
  const result: EncodedPacket[] = [];
  for await (const packet of packets) result.push(packet);
  return result;
}

const times = async (packets: AsyncIterable<EncodedPacket>) =>
  (await collect(packets)).map((packet) => packet.timestamp / 1000);

/** VP8 marks key frames in the lowest bit of the first byte, which keeps hand-made frames simple. */
const keyFrame = Uint8Array.of(0, 1, 2);
const deltaFrame = Uint8Array.of(1, 1, 2);

const int16 = (value: number) => Uint8Array.of((value >> 8) & 0xff, value & 0xff);

function block(track: number, time: number, data: Uint8Array, flags = 0): Uint8Array {
  return concat([Uint8Array.of(0x80 | track), int16(time), Uint8Array.of(flags), data]);
}

const simple = (track: number, time: number, data: Uint8Array, flags = 0) =>
  element(EbmlId.SimpleBlock, block(track, time, data, flags));

const cluster = (time: number, ...blocks: Uint8Array[]) =>
  element(EbmlId.Cluster, uintElement(EbmlId.ClusterTimestamp, time), ...blocks);

const unknownSize = (id: Uint8Array, ...content: Uint8Array[]) =>
  concat([id, encodeSize(UNKNOWN_SIZE), ...content]);

const ebmlHeader = element(EbmlId.Header, stringElement(EbmlId.DocType, 'webm'));

const videoTrack = (...extra: Uint8Array[]) =>
  element(
    EbmlId.TrackEntry,
    uintElement(EbmlId.TrackNumber, VIDEO),
    uintElement(EbmlId.TrackType, 1),
    stringElement(EbmlId.CodecId, 'V_VP8'),
    element(
      EbmlId.Video,
      uintElement(EbmlId.PixelWidth, 720),
      uintElement(EbmlId.PixelHeight, 576),
      ...extra,
    ),
  );

const audioTrack = (codec = 'A_OPUS', ...extra: Uint8Array[]) =>
  element(
    EbmlId.TrackEntry,
    uintElement(EbmlId.TrackNumber, AUDIO),
    uintElement(EbmlId.TrackType, 2),
    stringElement(EbmlId.CodecId, codec),
    element(EbmlId.CodecPrivate, Uint8Array.of(1, 2, 3)),
    element(
      EbmlId.Audio,
      floatElement(EbmlId.SamplingFrequency, 44100),
      uintElement(EbmlId.Channels, 2),
    ),
    ...extra,
  );

const info = (...fields: Uint8Array[]) => element(EbmlId.Info, ...fields);
const tracks = element(EbmlId.Tracks, videoTrack(), audioTrack());
const webm = (...content: Uint8Array[]) =>
  concat([ebmlHeader, element(EbmlId.Segment, ...content)]);

describe('WebmDemuxer with a file from the converter', () => {
  it('describes the file', async () => {
    const demuxer = await open(tinyWebm());
    expect(demuxer.container).toBe('webm');
    expect(demuxer.duration).toBe(2_008_000);
    expect(demuxer.video).toEqual({
      kind: 'video',
      width: 64,
      height: 48,
      decoderConfig: {
        codec: 'vp09.00.40.08',
        codedWidth: 64,
        codedHeight: 48,
        colorSpace: {
          matrix: 'smpte170m',
          primaries: 'smpte170m',
          transfer: 'smpte170m',
          fullRange: false,
        },
      },
    });
    expect(demuxer.audio).toMatchObject({ sampleRate: 48000, channels: 1 });
    expect(demuxer.audio?.decoderConfig.codec).toBe('opus');
    const description = demuxer.audio?.decoderConfig.description as Uint8Array;
    expect(new TextDecoder().decode(description.subarray(0, 8))).toBe('OpusHead');
    expect(description.length).toBe(19);
    const preSkip = new DataView(description.buffer).getUint16(10, true);
    expect(preSkip, 'timestamps already account for it').toBe(0);
  });

  it('returns the packets that ffprobe sees', async () => {
    const demuxer = await open(tinyWebm());
    const [video, audio] = await Promise.all([
      collect(demuxer.packets('video', 0, demuxer.duration)),
      collect(demuxer.packets('audio', 0, demuxer.duration)),
    ]);
    expect(video.map((p) => [p.timestamp / 1000, p.data.length, p.isKey])).toEqual(
      tinyVideoPackets,
    );
    expect(video.every((p) => p.duration === 100_000)).toBe(true);
    expect(audio.map((p) => p.data.length)).toEqual(tinyAudioPackets.map(([, size]) => size));
    expect(audio.every((p) => p.isKey && p.duration === 20_000)).toBe(true);
    // ffprobe rounds the codec delay of 6.5 ms.
    expect(audio[0].timestamp).toBe(-6500);
    audio.forEach((packet, i) => {
      expect(Math.abs(packet.timestamp / 1000 - tinyAudioPackets[i][0])).toBeLessThanOrEqual(0.5);
    });
  });

  it('starts at the key frame before the range and stops after it', async () => {
    const demuxer = await open(tinyWebm());
    const keys = tinyVideoPackets.filter(([, , isKey]) => isKey).map(([time]) => time);
    expect(keys).toEqual([0, 1000]);
    const range = (from: number, to: number) => times(demuxer.packets('video', from, to));
    expect(await range(1_350_000, 1_500_000)).toEqual([1000, 1100, 1200, 1300, 1400, 1500]);
    expect(await range(999_999, 1_000_000)).toEqual([
      0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000,
    ]);
    const audio = await times(demuxer.packets('audio', 1_000_000, 1_050_000));
    expect(audio[0]).toBeGreaterThan(960);
    expect(audio[0]).toBeLessThanOrEqual(1000);
    expect(audio.at(-1)).toBeGreaterThan(1030);
    expect(audio.at(-1)).toBeLessThanOrEqual(1050);
  });

  it('reads only what it is asked for', async () => {
    const file = new BlobByteSource(new Blob([tinyWebm() as BlobPart]));
    let reads = 0;
    const counting: ByteSource = {
      size: file.size,
      read: (...args) => {
        reads++;
        return file.read(...args);
      },
    };
    const demuxer = await WebmDemuxer.open(counting);
    reads = 0;
    const packets = demuxer.packets('video', 0, 2_000_000);
    expect(reads).toBe(0);
    for await (const packet of packets) {
      if (packet.timestamp > 0) break;
    }
    const readsWhenStopped = reads;
    await Promise.resolve();
    expect(reads).toBe(readsWhenStopped);
  });

  it('stops on abort', async () => {
    const demuxer = await open(tinyWebm());
    const controller = new AbortController();
    const iterate = async () => {
      for await (const _ of demuxer.packets('video', 0, 2_000_000, controller.signal)) {
        controller.abort();
      }
    };
    await expect(iterate()).rejects.toMatchObject({ name: 'AbortError' });
    await expect(iterate()).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('either works or reports a corrupt file when it is cut off anywhere', async () => {
    const file = tinyWebm();
    let complete = 0;
    for (let length = 0; length < file.length; length += 97) {
      try {
        const demuxer = await open(file.slice(0, length));
        await collect(demuxer.packets('video', 0, Infinity));
        await collect(demuxer.packets('audio', 0, Infinity));
        complete++;
      } catch (error) {
        expect(error).toMatchObject({ name: 'MediaError', code: 'corrupt' });
      }
    }
    // Only a cut in the index behind the last cluster can go unnoticed.
    expect(complete).toBeLessThanOrEqual(1);
  });

  it('survives damaged bytes', async () => {
    let random = 1;
    const next = (max: number) => (random = (random * 48271) % 2147483647) % max;
    for (let round = 0; round < 300; round++) {
      const file = tinyWebm();
      for (let i = 0; i < 5; i++) file[next(round % 2 ? 700 : file.length)] = next(256);
      try {
        const demuxer = await open(file);
        await collect(demuxer.packets('video', 500_000, 1_500_000));
        await collect(demuxer.packets('audio', 500_000, 1_500_000));
      } catch (error) {
        expect(error).toMatchObject({ name: 'MediaError' });
      }
    }
  });
});

describe('WebmDemuxer with hand-made files', () => {
  it('finds packets without cues and measures a missing duration', async () => {
    const demuxer = await open(
      webm(
        tracks,
        cluster(0, simple(VIDEO, 0, keyFrame), simple(VIDEO, 40, deltaFrame)),
        element(EbmlId.Void, new Uint8Array(50)),
        cluster(1000, simple(VIDEO, 0, keyFrame), simple(VIDEO, 40, deltaFrame)),
        cluster(2000, simple(VIDEO, 0, deltaFrame), simple(VIDEO, 40, keyFrame)),
      ),
    );
    expect(demuxer.duration).toBe(2_040_000);
    expect(await times(demuxer.packets('video', 1_500_000, 2_000_000))).toEqual([1000, 1040, 2000]);
    expect(await times(demuxer.packets('video', 2_000_000, 2_010_000))).toEqual([1000, 1040, 2000]);
    expect(await times(demuxer.packets('video', 9_000_000, 9_000_000))).toEqual([2040]);
    expect(await collect(demuxer.packets('audio', 0, 2_000_000))).toEqual([]);
  });

  it('walks through clusters only as far as needed', async () => {
    const payload = new Uint8Array(100_000);
    const file = webm(
      info(floatElement(EbmlId.Duration, 50_000)),
      tracks,
      ...Array.from({ length: 50 }, (_, i) => cluster(i * 1000, simple(VIDEO, 0, payload))),
    );
    const blob = new BlobByteSource(new Blob([file as BlobPart]));
    let furthest = 0;
    const demuxer = await WebmDemuxer.open({
      size: blob.size,
      read: (offset, length) => {
        furthest = Math.max(furthest, offset);
        return blob.read(offset, length);
      },
    });
    expect(furthest).toBeLessThan(100_000);
    expect(await times(demuxer.packets('video', 4_000_000, 5_000_000))).toEqual([4000, 5000]);
    expect(furthest).toBeLessThan(800_000);
  });

  it('reads a live recording, where segment and clusters have no size', async () => {
    const demuxer = await open(
      concat([
        ebmlHeader,
        unknownSize(
          encodeUint(EbmlId.Segment),
          tracks,
          unknownSize(
            CLUSTER_ID,
            uintElement(EbmlId.ClusterTimestamp, 0),
            simple(VIDEO, 0, keyFrame),
            simple(VIDEO, 33, deltaFrame),
          ),
          unknownSize(
            CLUSTER_ID,
            uintElement(EbmlId.ClusterTimestamp, 1000),
            simple(VIDEO, 0, keyFrame),
          ),
          element(EbmlId.Tags),
          cluster(2000, simple(VIDEO, 0, keyFrame)),
        ),
      ]),
    );
    expect(demuxer.duration).toBe(2_000_000);
    expect(await times(demuxer.packets('video', 0, 5_000_000))).toEqual([0, 33, 1000, 2000]);
    expect(await times(demuxer.packets('video', 1_500_000, 1_500_000))).toEqual([1000]);
  });

  it('does not trust a cue that points to a cluster without a key frame', async () => {
    const first = cluster(0, simple(VIDEO, 0, keyFrame));
    const second = cluster(1000, simple(VIDEO, 0, deltaFrame, 0x80));
    const cue = (time: number, position: number) =>
      element(
        EbmlId.CuePoint,
        uintElement(EbmlId.CueTime, time),
        element(
          EbmlId.CueTrackPositions,
          uintElement(EbmlId.CueTrack, VIDEO),
          uintElement(EbmlId.CueClusterPosition, position, 4),
        ),
      );
    const withCues = (cuesSize: number): Uint8Array => {
      const start = tracks.length + cuesSize;
      return element(EbmlId.Cues, cue(0, start), cue(1000, start + first.length));
    };
    const cues = withCues(withCues(0).length);
    const demuxer = await open(webm(tracks, cues, first, second));
    const packets = await collect(demuxer.packets('video', 1_000_000, 1_000_000));
    expect(packets.map((p) => [p.timestamp, p.isKey])).toEqual([
      [0, true],
      [1_000_000, false],
    ]);
  });

  it('understands block groups', async () => {
    const group = (...content: Uint8Array[]) => element(EbmlId.BlockGroup, ...content);
    const demuxer = await open(
      webm(
        tracks,
        cluster(
          100,
          group(
            element(EbmlId.Block, block(VIDEO, -20, keyFrame)),
            uintElement(EbmlId.BlockDuration, 45),
          ),
          group(
            element(EbmlId.ReferenceBlock, Uint8Array.of(0xd8)),
            element(EbmlId.Block, block(VIDEO, 25, deltaFrame)),
          ),
        ),
      ),
    );
    const packets = await collect(demuxer.packets('video', 0, 1_000_000));
    expect(packets.map((p) => [p.timestamp, p.duration, p.isKey])).toEqual([
      [80_000, 45_000, true],
      [125_000, null, false],
    ]);
  });

  it('applies the time scale and the codec delay', async () => {
    const demuxer = await open(
      webm(
        info(uintElement(EbmlId.TimestampScale, 100_000), floatElement(EbmlId.Duration, 12_345.5)),
        element(
          EbmlId.Tracks,
          videoTrack(),
          audioTrack('A_OPUS', uintElement(EbmlId.CodecDelay, 6_500_000)),
        ),
        cluster(5, simple(VIDEO, 0, keyFrame), simple(AUDIO, 1, Uint8Array.of(0xfc))),
      ),
    );
    expect(demuxer.duration).toBe(1_234_550);
    expect(await times(demuxer.packets('video', 0, 1_000_000))).toEqual([0.5]);
    expect(await times(demuxer.packets('audio', 0, 1_000_000))).toEqual([-5.9]);
  });

  it.each([
    ['takes the delay from the OpusHead when the file names no codec delay', [], -0.5],
    ['prefers the codec delay of the file', [uintElement(EbmlId.CodecDelay, 0)], 6],
  ])('%s', async (_, extra, time) => {
    // OpusHead, version 1, 2 channels, pre-skip 312 (6.5 ms).
    const opusHead = Uint8Array.of(
      ...new TextEncoder().encode('OpusHead'),
      1,
      2,
      0x38,
      1,
      0x80,
      0xbb,
      0,
      0,
      0,
      0,
      0,
    );
    const demuxer = await open(
      webm(
        element(
          EbmlId.Tracks,
          videoTrack(),
          audioTrack('A_OPUS', element(EbmlId.CodecPrivate, opusHead), ...extra),
        ),
        cluster(5, simple(VIDEO, 0, keyFrame), simple(AUDIO, 1, Uint8Array.of(0xfc))),
      ),
    );
    expect(await times(demuxer.packets('audio', 0, 1_000_000))).toEqual([time]);
    const description = demuxer.audio?.decoderConfig.description as Uint8Array;
    expect([description[10], description[11]]).toEqual([0, 0]);
  });

  it('starts Vorbis early, because the first packet gives no sound', async () => {
    const sounds = Array.from({ length: 50 }, (_, i) => simple(AUDIO, i * 20, Uint8Array.of(i)));
    const demuxer = await open(
      webm(
        element(EbmlId.Tracks, videoTrack(), audioTrack('A_VORBIS')),
        cluster(0, simple(VIDEO, 0, keyFrame), ...sounds),
      ),
    );
    expect(demuxer.audio).toMatchObject({ sampleRate: 44100, channels: 2 });
    const packets = await collect(demuxer.packets('audio', 500_000, 540_000));
    expect(packets.map((p) => [p.data[0], p.timestamp / 1000])).toEqual([
      [20, 420],
      [21, 420],
      [22, 440],
      [23, 460],
      [24, 480],
      [25, 500],
      [26, 520],
      [27, 540],
    ]);
  });

  describe('lacing', () => {
    // The first byte 0x98 makes these Opus packets of 20 ms.
    const frames = [5, 300, 2].map((length) => new Uint8Array(length).fill(0x98));
    const all = concat(frames);
    const same = [4, 4, 4].map((length) => new Uint8Array(length).fill(0x98));
    const difference = Uint8Array.of(0x40 | ((295 + 8191) >> 8), (295 + 8191) & 0xff);

    it.each([
      ['xiph', 0x02, [Uint8Array.of(2, 5, 255, 45), all], frames],
      ['fixed-size', 0x04, [Uint8Array.of(2), ...same], same],
      ['ebml', 0x06, [Uint8Array.of(2, 0x85), difference, all], frames],
    ])('splits %s lacing', async (_, flags, data, expected) => {
      const demuxer = await open(
        webm(
          tracks,
          cluster(0, simple(VIDEO, 0, keyFrame), simple(AUDIO, 10, concat(data), flags)),
        ),
      );
      const packets = await collect(demuxer.packets('audio', 0, 1_000_000));
      expect(packets.map((p) => p.data)).toEqual(expected);
      expect(packets.map((p) => p.timestamp)).toEqual([10_000, 30_000, 50_000]);
    });

    it.each([
      ['a missing count', 0x02, []],
      ['sizes beyond the block', 0x02, [1, 50, 1]],
      ['endless sizes', 0x02, [1, 255, 255]],
      ['uneven fixed sizes', 0x04, [1, 1, 2, 3]],
      ['negative sizes', 0x06, [2, 0x81, 0x80, 1, 2, 3]],
    ])('rejects %s', async (_, flags, data) => {
      const demuxer = await open(
        webm(
          info(floatElement(EbmlId.Duration, 100)),
          tracks,
          cluster(0, simple(AUDIO, 0, Uint8Array.from(data), flags)),
        ),
      );
      await expect(collect(demuxer.packets('audio', 0, 1))).rejects.toMatchObject({
        code: 'corrupt',
      });
    });
  });

  it('takes the display size in pixels, or else the picture without its crop', async () => {
    const videoOf = async (...fields: Uint8Array[]) =>
      (await open(webm(element(EbmlId.Tracks, videoTrack(...fields)), cluster(0)))).video;
    expect(
      await videoOf(uintElement(EbmlId.DisplayWidth, 1024), uintElement(EbmlId.DisplayHeight, 576)),
    ).toMatchObject({
      width: 1024,
      height: 576,
      decoderConfig: { codedWidth: 720, displayAspectWidth: 1024, displayAspectHeight: 576 },
    });
    expect(
      await videoOf(
        uintElement(EbmlId.PixelCropTop, 8),
        uintElement(EbmlId.PixelCropBottom, 8),
        uintElement(EbmlId.DisplayWidth, 16),
        uintElement(EbmlId.DisplayHeight, 9),
        uintElement(EbmlId.DisplayUnit, 3),
      ),
    ).toMatchObject({ width: 720, height: 560 });
  });

  it.each([
    ['nothing', new Uint8Array(0), 'corrupt'],
    ['an MP4 file', new TextEncoder().encode('\0\0\0\x18ftypmp42\0\0\0\0'), 'corrupt'],
    [
      'another EBML format',
      element(EbmlId.Header, stringElement(EbmlId.DocType, 'x')),
      'unsupported',
    ],
    ['no segment', ebmlHeader, 'corrupt'],
    ['no tracks', webm(cluster(0)), 'corrupt'],
    ['no video', webm(element(EbmlId.Tracks, audioTrack())), 'unsupported'],
    [
      'unknown sound',
      webm(element(EbmlId.Tracks, videoTrack(), audioTrack('A_AAC'))),
      'unsupported',
    ],
    [
      'a header that claims a terabyte',
      concat([
        ebmlHeader,
        encodeUint(EbmlId.Segment),
        encodeSize(2 ** 41),
        encodeUint(EbmlId.Tracks),
        encodeSize(2 ** 40),
      ]),
      'corrupt',
    ],
  ])('rejects %s', async (_, file, code) => {
    await expect(open(file)).rejects.toMatchObject({ name: 'MediaError', code });
  });
});
