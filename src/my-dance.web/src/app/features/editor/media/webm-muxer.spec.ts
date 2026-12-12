import { describe, expect, it } from 'vitest';
import { BlobByteSource } from './byte-source';
import { EbmlId, children, readHeader, readString, readUint } from './ebml';
import { EncodedPacket, MediaDemuxer } from './media-types';
import { WebmDemuxer } from './webm-demuxer';
import { tinyWebm } from './webm-fixture';
import { WebmMuxer, WebmMuxerOptions } from './webm-muxer';

const video = { codec: 'vp8', width: 64, height: 48, frameRate: 10 } as const;
const audio = {
  sampleRate: 48000,
  channels: 1,
  codecPrivate: Uint8Array.of(1, 2, 3),
  codecDelay: 6500,
};

const frame = (ms: number, isKey = false, size = 3): EncodedPacket => {
  const data = new Uint8Array(size).fill(1);
  data[0] = isKey ? 0 : 1;
  return { data, timestamp: ms * 1000, duration: 100_000, isKey };
};
const sound = (ms: number): EncodedPacket => ({
  data: Uint8Array.of(0x98, 1),
  timestamp: ms * 1000,
  duration: 20_000,
  isKey: true,
});

async function collect(packets: AsyncIterable<EncodedPacket>): Promise<EncodedPacket[]> {
  const result: EncodedPacket[] = [];
  for await (const packet of packets) result.push(packet);
  return result;
}

const open = (file: Blob): Promise<MediaDemuxer> => WebmDemuxer.open(new BlobByteSource(file));

/** Segment children with their positions relative to the segment data. */
async function layout(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ebml = readHeader(bytes, 0);
  const segmentAt = ebml.headerSize + ebml.size;
  const segment = readHeader(bytes, segmentAt);
  const content = bytes.subarray(segmentAt + segment.headerSize);
  expect(segment.size).toBe(content.length);
  return [...children(content)].map(({ id, data }) => ({
    id,
    data,
    position: positionOf(content, data),
  }));
}

/** An element's position, going back from its payload over the size and the id. */
function positionOf(content: Uint8Array, data: Uint8Array): number {
  const start = data.byteOffset - content.byteOffset;
  for (let headerSize = 2; ; headerSize++) {
    try {
      const header = readHeader(content, start - headerSize);
      if (header.headerSize === headerSize && header.size === data.length)
        return start - headerSize;
    } catch {
      // Not the start of an element.
    }
  }
}

const clustersOf = (parts: Awaited<ReturnType<typeof layout>>) =>
  parts
    .filter(({ id }) => id === EbmlId.Cluster)
    .map(({ data, position }) => {
      const [time, ...blocks] = [...children(data)].map((child) => child.data);
      return {
        position,
        time: readUint(time),
        blocks: blocks.map((b) => [b[0] & 0x7f, ((b[1] << 24) | (b[2] << 16)) >> 16]),
      };
    });

describe('WebmMuxer', () => {
  it('writes a file that reads back the same', async () => {
    const source = await open(new Blob([tinyWebm() as BlobPart]));
    const videoPackets = await collect(source.packets('video', 0, Infinity));
    const audioPackets = await collect(source.packets('audio', 0, Infinity));
    const muxer = new WebmMuxer({
      video: { ...video, codec: 'vp9' },
      audio: {
        ...audio,
        codecPrivate: source.audio?.decoderConfig.description as Uint8Array,
      },
    });
    for (const packet of videoPackets) muxer.addVideo(packet);
    // The demuxer has subtracted the delay, the muxer wants it as the encoder gives it.
    for (const p of audioPackets) muxer.addAudio({ ...p, timestamp: p.timestamp + 6500 });
    const file = muxer.finalize();
    expect(file.type).toBe('video/webm');

    const copy = await open(file);
    expect(copy.video).toEqual(source.video);
    expect(copy.audio).toEqual(source.audio);
    expect(await collect(copy.packets('video', 0, Infinity))).toEqual(videoPackets);
    expect(await collect(copy.packets('audio', 0, Infinity))).toEqual(audioPackets);
    // The last sound ends at 1994.5 - 0.5 + 20 ms.
    expect(Math.abs(copy.duration - 2_014_500)).toBeLessThan(1000);
  });

  it('ends the sound early with padding to drop', async () => {
    const muxer = new WebmMuxer({ video, audio });
    for (let ms = 0; ms < 1000; ms += 100) muxer.addVideo(frame(ms, ms === 0));
    for (let ms = 0; ms < 1000; ms += 20) muxer.addAudio(sound(ms));
    muxer.addAudio({ ...sound(1000), duration: 6500, discardPadding: 13_500 });
    const file = muxer.finalize();

    const lastCluster = (await layout(file)).filter(({ id }) => id === EbmlId.Cluster).at(-1)!;
    const group = [...children(lastCluster.data)].find(({ id }) => id === EbmlId.BlockGroup)!;
    const fields = new Map([...children(group.data)].map(({ id, data }) => [id, data]));
    expect(readUint(fields.get(EbmlId.DiscardPadding)!)).toBe(13_500_000);
    expect(readUint(fields.get(EbmlId.BlockDuration)!)).toBe(7);

    const copy = await open(file);
    const sounds = await collect(copy.packets('audio', 0, Infinity));
    expect(sounds).toHaveLength(51);
    expect(sounds.at(-1)).toMatchObject({ timestamp: 993_500, data: Uint8Array.of(0x98, 1) });
    // Picture and sound both end at 1000 ms: 1000 + 6.5 - 6.5.
    expect(copy.duration).toBe(1_000_000);
  });

  it('keeps colours that are set while packets come in', async () => {
    const colorSpace = { matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', fullRange: true };
    const muxer = new WebmMuxer({ video });
    muxer.addVideo(frame(0, true));
    muxer.setVideoColorSpace(colorSpace as VideoColorSpaceInit);
    const copy = await open(muxer.finalize());
    expect(copy.video.decoderConfig.colorSpace).toEqual(colorSpace);
  });

  it('sorts the tracks by time and starts a cluster at every key frame', async () => {
    const muxer = new WebmMuxer({ video, audio });
    for (const ms of [0, 100, 200, 300]) muxer.addVideo(frame(ms, ms === 0 || ms === 200));
    for (const ms of [0, 60, 120, 200, 260]) muxer.addAudio(sound(ms));
    expect(clustersOf(await layout(muxer.finalize()))).toMatchObject([
      {
        time: 0,
        blocks: [
          [1, 0],
          [2, 0],
          [2, 60],
          [1, 100],
          [2, 120],
        ],
      },
      {
        time: 200,
        blocks: [
          [1, 0],
          [2, 0],
          [2, 60],
          [1, 100],
        ],
      },
    ]);
  });

  it('keeps clusters short without key frames and when one track ends early', async () => {
    const muxer = new WebmMuxer({ video, audio });
    muxer.addVideo(frame(0, true));
    muxer.addAudio(sound(0));
    muxer.endAudio();
    for (let ms = 100; ms <= 60_000; ms += 100) muxer.addVideo(frame(ms));
    const clusters = clustersOf(await layout(muxer.finalize()));
    expect(clusters.map(({ time }) => time)).toEqual(
      Array.from({ length: 13 }, (_, i) => i * 5000),
    );
    expect(clusters.flatMap(({ blocks }) => blocks).length).toBe(602);
  });

  it('points to its parts from the seek head and the cues', async () => {
    const creationTime = new Date('2024-03-13T18:02:29Z');
    const muxer = new WebmMuxer({ video, creationTime });
    for (let ms = 0; ms < 3000; ms += 100) muxer.addVideo(frame(ms, ms % 1000 === 0, 5000));
    const parts = await layout(muxer.finalize());

    const seekHead = parts.find(({ id }) => id === EbmlId.SeekHead);
    const seeks = [...children(seekHead?.data ?? new Uint8Array(0))].map(({ data }) =>
      [...children(data)].map((field) => readUint(field.data)),
    );
    const expected = [EbmlId.Info, EbmlId.Tracks, EbmlId.Cues, EbmlId.Tags].map((id) => [
      id,
      parts.find((part) => part.id === id)?.position,
    ]);
    expect(seeks).toEqual(expected);

    const cues = parts.find(({ id }) => id === EbmlId.Cues);
    const cuePoints = [...children(cues?.data ?? new Uint8Array(0))].map(({ data }) => {
      const [time, positions] = [...children(data)];
      return [readUint(time.data), readUint([...children(positions.data)][1].data)];
    });
    expect(cuePoints).toEqual(clustersOf(parts).map(({ time, position }) => [time, position]));
    expect(cuePoints.length).toBe(3);
  });

  it('writes the creation time as a tag of the video track', async () => {
    const tagsOf = async (options: WebmMuxerOptions) => {
      const muxer = new WebmMuxer(options);
      muxer.addVideo(frame(0, true));
      return (await layout(muxer.finalize())).find(({ id }) => id === EbmlId.Tags);
    };
    expect(await tagsOf({ video })).toBeUndefined();
    const tags = await tagsOf({ video, creationTime: new Date('2024-03-13T18:02:29Z') });
    const text = readString(tags?.data.filter((byte) => byte >= 0x20) ?? new Uint8Array(0));
    expect(text).toContain('creation_time');
    expect(text).toContain('2024-03-13T18:02:29.000000Z');
  });

  it('handles more data than one blob part', async () => {
    const muxer = new WebmMuxer({ video });
    for (let i = 0; i < 25; i++) muxer.addVideo(frame(i * 1000, i % 2 === 0, 1024 * 1024));
    const demuxer = await open(muxer.finalize());
    expect(demuxer.duration).toBe(24_100_000);
    const packets = await collect(demuxer.packets('video', 21_000_000, 22_000_000));
    expect(packets.map((p) => p.timestamp / 1_000_000)).toEqual([20, 21, 22]);
  });

  it('refuses packets after the end of a track', () => {
    const muxer = new WebmMuxer({ video });
    expect(() => muxer.addAudio(sound(0))).toThrow();
    muxer.endVideo();
    expect(() => muxer.addVideo(frame(0))).toThrow();
  });
});
