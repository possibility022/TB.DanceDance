import { StereoChunk } from '../audio/stereo-buffer';
import { MediaDemuxer } from '../media/media-types';
import { Clip } from '../model/project';
import { clipSound, placeSound } from './clip-sound';
import { projectOf } from './test-projects';

const RATE = 48_000;
const PACKET = 20_000;

describe('placeSound', () => {
  it('cuts the run-up exactly at the start of the clip', () => {
    expect(placeSound(0, -4800, 960, RATE)).toEqual({ silence: 0, skip: 960 });
    expect(placeSound(0, -10, 960, RATE)).toEqual({ silence: 0, skip: 10 });
  });

  it('fills holes with silence and ignores rounding', () => {
    expect(placeSound(0, 100, 960, RATE)).toEqual({ silence: 100, skip: 0 });
    expect(placeSound(5000, 5400, 960, RATE)).toEqual({ silence: 0, skip: 0 });
    expect(placeSound(5000, 4600, 960, RATE)).toEqual({ silence: 0, skip: 0 });
    expect(placeSound(5000, 9000, 960, RATE)).toEqual({ silence: 4000, skip: 0 });
    expect(placeSound(5000, 4000, 960, RATE)).toEqual({ silence: 0, skip: 960 });
  });
});

describe('clipSound', () => {
  let open = 0;

  /** Every sample holds its own time in the source in seconds, divided by 100. */
  class FakeDecoder extends EventTarget {
    state: CodecState = 'unconfigured';
    decodeQueueSize = 0;
    /** Like the real one, it counts time from the first packet after a flush. */
    private time: number | null = null;
    static firstTimes: number[] = [];
    static startsWithNothing = false;
    static copyFails = false;
    constructor(private readonly init: AudioDecoderInit) {
      super();
    }
    configure() {
      this.state = 'configured';
    }
    decode({ timestamp, data }: EncodedAudioChunk & { data: Uint8Array }) {
      const first = new DataView(data.buffer).getFloat64(0) / 1e6;
      if (this.time === null) {
        FakeDecoder.firstTimes.push(timestamp);
        if (FakeDecoder.startsWithNothing) {
          open++;
          const close = () => open--;
          this.init.output({ timestamp: 0, numberOfFrames: 0, close } as unknown as AudioData);
        }
      }
      this.time ??= timestamp;
      open++;
      this.init.output({
        timestamp: this.time,
        sampleRate: RATE,
        numberOfChannels: 2,
        numberOfFrames: 960,
        copyTo: (target: Float32Array) => {
          if (FakeDecoder.copyFails) throw new RangeError('no such plane');
          for (let i = 0; i < target.length; i++) target[i] = (first + i / RATE) / 100;
        },
        close: () => open--,
      } as unknown as AudioData);
      this.time += PACKET;
    }
    async flush() {
      this.time = null;
    }
    close() {
      this.state = 'closed';
    }
  }

  const demuxerOf = (...times: number[]) =>
    ({
      audio: { decoderConfig: { codec: 'opus' } },
      async *packets(_: string, from: number, to: number) {
        for (const timestamp of times) {
          if (timestamp < from - PACKET || timestamp > to) continue;
          // The packet knows its real time, whatever time the decoder is told.
          const data = new Uint8Array(8);
          new DataView(data.buffer).setFloat64(0, timestamp);
          yield { data, timestamp, duration: PACKET, isKey: true };
        }
      },
    }) as unknown as MediaDemuxer;
  const every = (from: number, to: number) =>
    Array.from({ length: (to - from) / PACKET }, (_, i) => from + i * PACKET);

  async function render(demuxer: MediaDemuxer | null, clip: Partial<Clip>, frames: number) {
    const [full] = projectOf([clip]).clips;
    const left: number[] = [];
    const signal = new AbortController().signal;
    for await (const chunk of clipSound(
      demuxer,
      full,
      frames,
      signal,
    ) as AsyncIterable<StereoChunk>) {
      left.push(...chunk[0]);
    }
    return left;
  }

  beforeEach(() => {
    open = 0;
    FakeDecoder.firstTimes = [];
    FakeDecoder.startsWithNothing = false;
    FakeDecoder.copyFails = false;
    vi.stubGlobal('AudioDecoder', FakeDecoder);
    vi.stubGlobal(
      'EncodedAudioChunk',
      class {
        constructor(init: EncodedAudioChunkInit) {
          Object.assign(this, init);
        }
      },
    );
  });
  afterEach(() => {
    expect(open).toBe(0);
    vi.unstubAllGlobals();
  });

  it('starts exactly at the in point', async () => {
    const sound = await render(demuxerOf(...every(0, 4e6)), { in: 1.2345, out: 2.2345 }, RATE);
    expect(sound).toHaveLength(RATE);
    expect(sound[24_000] * 100).toBeCloseTo(1.7345, 4);
  });

  it('keeps its place after a hole', async () => {
    const demuxer = demuxerOf(...every(0, 1e6), ...every(1.5e6, 3e6));
    const sound = await render(demuxer, { in: 0.5, out: 2.5 }, 2 * RATE);
    expect(sound[0.75 * RATE]).toBe(0);
    expect(sound[1.5 * RATE] * 100).toBeCloseTo(2, 4);
  });

  it.each([0, 0.0065, 0.02, 1])(
    'never gives the decoder a time before zero (in: %f)',
    async (from) => {
      const demuxer = demuxerOf(...every(-6500, 3e6));
      const sound = await render(demuxer, { in: from, out: from + 1 }, RATE);
      expect(sound[0.5 * RATE] * 100).toBeCloseTo(from + 0.5, 4);
      expect(FakeDecoder.firstTimes[0]).toBeGreaterThanOrEqual(0);
      // Later times are kept, as the decoder does not mind them.
      if (from === 1) expect(FakeDecoder.firstTimes[0]).toBeGreaterThan(800_000);
    },
  );

  it('keeps shifting after a hole', async () => {
    const demuxer = demuxerOf(...every(-6500, 1e6 - 6500), ...every(1.5e6, 3e6));
    const sound = await render(demuxer, { in: 0, out: 2.5 }, 2.5 * RATE);
    expect(sound[1.25 * RATE]).toBe(0);
    expect(sound[2 * RATE] * 100).toBeCloseTo(2, 4);
  });

  it('ignores empty output', async () => {
    FakeDecoder.startsWithNothing = true;
    const sound = await render(demuxerOf(...every(0, 4e6)), { in: 2, out: 3 }, RATE);
    expect(sound[0.5 * RATE] * 100).toBeCloseTo(2.5, 4);
  });

  it('closes the sound when copying it fails', async () => {
    FakeDecoder.copyFails = true;
    const sound = render(demuxerOf(...every(0, 4e6)), { in: 0, out: 1 }, RATE);
    await expect(sound).rejects.toThrow(RangeError);
    // afterEach checks that nothing is left open.
  });

  it('is silent without sound', async () => {
    expect(await render(null, { in: 0, out: 1 }, 30_000)).toEqual(new Array(30_000).fill(0));
    expect(await render(demuxerOf(), { in: 0, out: 1 }, 100)).toEqual(new Array(100).fill(0));
  });
});
