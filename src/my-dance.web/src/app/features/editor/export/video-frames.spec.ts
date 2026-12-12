import { EncodedPacket, MediaDemuxer, MediaError } from '../media/media-types';
import { pickFrame, VideoFrameReader } from './video-frames';

/** Indexes of the source frames shown, as the reader would pick them. */
function shownFrames(
  timestamps: readonly number[],
  options: { count: number; fps: number; speed?: number; from?: number },
): number[] {
  const { count, fps, speed = 1, from = 0 } = options;
  const step = (speed * 1e6) / fps;
  let shown: number | null = null;
  return Array.from({ length: count }, (_, n) => {
    const pick = pickFrame(timestamps, from + n * step, step, shown);
    shown = timestamps[pick];
    return pick;
  });
}

const regular = (fps: number, count = 400, start = 0) =>
  Array.from({ length: count }, (_, i) => Math.round(start + (i * 1e6) / fps));
const milliseconds = (times: number[]) => times.map((time) => Math.round(time / 1000) * 1000);

describe('pickFrame', () => {
  it('shows every frame once when the rates are equal, despite times rounded to milliseconds', () => {
    const expected = Array.from({ length: 300 }, (_, i) => i);
    expect(shownFrames(milliseconds(regular(30)), { count: 300, fps: 30 })).toEqual(expected);
    expect(shownFrames(milliseconds(regular(60)), { count: 300, fps: 60 })).toEqual(expected);
  });

  it('adapts 60 to 30 and 25 to 30', () => {
    const sixty = milliseconds(regular(60));
    expect(shownFrames(sixty, { count: 5, fps: 30 })).toEqual([0, 2, 4, 6, 8]);
    const twentyFive = milliseconds(regular(25));
    expect(shownFrames(twentyFive, { count: 8, fps: 30 })).toEqual([0, 0, 1, 2, 3, 4, 5, 5]);
  });

  it('repeats frames in slow motion and leaves some out in fast motion', () => {
    const times = milliseconds(regular(30));
    expect(shownFrames(times, { count: 6, fps: 30, speed: 0.5 })).toEqual([0, 0, 1, 1, 2, 2]);
    expect(shownFrames(times, { count: 5, fps: 30, speed: 2 })).toEqual([0, 2, 4, 6, 8]);
    expect(shownFrames(times, { count: 5, fps: 30, speed: 1.5 })).toEqual([0, 1, 3, 4, 6]);
  });

  it.each([29.97, 30.03])('does not flicker while %f fps drifts past 30 fps', (rate) => {
    const times = milliseconds(regular(rate, 2100, 500));
    const steps = shownFrames(times, { count: 2000, fps: 30 }).map((f, i, all) => f - all[i - 1]);
    const irregular = steps.slice(1).filter((step) => step !== 1);
    // One frame too many or too few every 33 seconds.
    expect(irregular.length).toBeLessThanOrEqual(3);
  });

  it('follows a variable frame rate', () => {
    const times = [0, 30_000, 200_000, 210_000, 500_000];
    expect(
      [0, 100_000, 205_000, 300_000, 900_000].map((t) => pickFrame(times, t, 1, null)),
    ).toEqual([0, 1, 2, 3, 4]);
  });

  it('uses the first frame before anything has started', () => {
    expect(pickFrame([700_000, 733_000], 0, 33_333, null)).toBe(0);
  });
});

/** Stands in for VideoFrame and VideoDecoder, and counts what is left open. */
class FakeFrame {
  static open = 0;
  isOpen = true;
  constructor(readonly timestamp: number) {
    FakeFrame.open++;
  }
  close() {
    if (this.isOpen) FakeFrame.open--;
    this.isOpen = false;
  }
}

class FakeDecoder extends EventTarget {
  static created: VideoDecoderConfig[] = [];
  static failAt: { timestamp: number; acceleration?: HardwareAcceleration } | null = null;
  static refuse: HardwareAcceleration[] = [];
  /** Takes packets but gives no pictures, and never finishes a flush. */
  static stuck: HardwareAcceleration[] = [];
  state: CodecState = 'unconfigured';
  decodeQueueSize = 0;
  private config!: VideoDecoderConfig;
  private work = Promise.resolve();

  constructor(private readonly init: VideoDecoderInit) {
    super();
  }
  configure(config: VideoDecoderConfig) {
    if (FakeDecoder.refuse.includes(config.hardwareAcceleration!)) {
      this.state = 'closed';
      throw new DOMException('no', 'NotSupportedError');
    }
    this.config = config;
    this.state = 'configured';
    FakeDecoder.created.push(config);
  }
  decode({ timestamp }: EncodedVideoChunk) {
    this.decodeQueueSize++;
    if (FakeDecoder.stuck.includes(this.config.hardwareAcceleration!)) return;
    this.work = this.work.then(() => {
      if (this.state === 'closed') return;
      this.decodeQueueSize--;
      const { failAt } = FakeDecoder;
      const isOther =
        failAt?.acceleration && failAt.acceleration !== this.config.hardwareAcceleration;
      if (failAt?.timestamp === timestamp && !isOther) {
        this.state = 'closed';
        this.init.error(new DOMException('broken', 'EncodingError'));
        return;
      }
      this.init.output(new FakeFrame(timestamp) as unknown as VideoFrame);
      this.dispatchEvent(new Event('dequeue'));
    });
  }
  async flush() {
    if (FakeDecoder.stuck.includes(this.config.hardwareAcceleration!)) {
      await new Promise(() => undefined);
    }
    await this.work;
    if (this.state === 'closed') throw new DOMException('closed', 'AbortError');
  }
  close() {
    this.state = 'closed';
  }
}

/** 10 frames per second with a key frame each second. */
class FakeDemuxer {
  jumps: number[] = [];
  given = 0;
  readonly video = { width: 1, height: 1, decoderConfig: { codec: 'vp8' } };
  constructor(private readonly times: readonly number[]) {}

  async *packets(_: string, from: number, to: number, signal?: AbortSignal) {
    const keys = this.times.filter((time, i) => i % 10 === 0 && time <= from);
    const start = keys.at(-1) ?? this.times[0];
    if (to === Infinity) this.jumps.push(from);
    for (const timestamp of this.times) {
      signal?.throwIfAborted();
      if (timestamp < start || timestamp > to) continue;
      if (to === Infinity) this.given++;
      const isKey = this.times.indexOf(timestamp) % 10 === 0;
      yield { data: new Uint8Array(1), timestamp, duration: null, isKey } satisfies EncodedPacket;
    }
  }
}

describe('VideoFrameReader', () => {
  const STEP = 100_000;
  const abort = { controller: new AbortController() };
  const readerOf = (demuxer: FakeDemuxer) =>
    new VideoFrameReader(demuxer as unknown as MediaDemuxer, abort.controller.signal);
  const read = async (reader: VideoFrameReader, from: number, to: number) => {
    const shown: number[] = [];
    for (let time = from; time < to; time += STEP) {
      shown.push((await reader.frameAt(time, STEP)).timestamp);
    }
    return shown;
  };
  const range = (from: number, to: number) =>
    Array.from({ length: (to - from) / STEP }, (_, i) => from + i * STEP);

  beforeEach(() => {
    FakeFrame.open = 0;
    FakeDecoder.created = [];
    FakeDecoder.failAt = null;
    FakeDecoder.refuse = [];
    FakeDecoder.stuck = [];
    abort.controller = new AbortController();
    vi.stubGlobal('VideoDecoder', FakeDecoder);
    vi.stubGlobal(
      'EncodedVideoChunk',
      class {
        constructor(init: EncodedVideoChunkInit) {
          Object.assign(this, init);
        }
      },
    );
  });
  afterEach(() => {
    expect(FakeFrame.open).toBe(0);
    vi.unstubAllGlobals();
  });

  it('gives the frames from any time on, with only a few open and decoded ahead', async () => {
    const demuxer = new FakeDemuxer(regular(10, 100));
    const reader = readerOf(demuxer);
    await reader.seek(2_500_000);
    for (const time of range(2_500_000, 6_000_000)) {
      expect((await reader.frameAt(time, STEP)).timestamp).toBe(time);
      expect(FakeFrame.open).toBeLessThanOrEqual(12);
    }
    expect(demuxer.given).toBeLessThan(60);
    reader.close();
  });

  it('continues into the next clip, and jumps only when that skips something', async () => {
    const demuxer = new FakeDemuxer(regular(10, 100));
    const reader = readerOf(demuxer);
    await reader.seek(0);
    await read(reader, 0, 1_000_000);
    await reader.seek(1_000_000);
    expect(await read(reader, 1_000_000, 1_200_000)).toEqual([1_000_000, 1_100_000]);
    await reader.seek(1_900_000);
    expect(await read(reader, 1_900_000, 2_000_000)).toEqual([1_900_000]);
    expect(demuxer.jumps).toEqual([0]);

    await reader.seek(8_000_000);
    expect(await read(reader, 8_000_000, 8_200_000)).toEqual([8_000_000, 8_100_000]);
    await reader.seek(300_000);
    expect(await read(reader, 300_000, 500_000)).toEqual([300_000, 400_000]);
    expect(demuxer.jumps).toEqual([0, 8_000_000, 300_000]);
    reader.close();
  });

  it('holds the last frame after the end and shows the first one before the start', async () => {
    const reader = readerOf(new FakeDemuxer([500_000, 600_000, 700_000]));
    await reader.seek(0);
    expect(await read(reader, 300_000, 1_000_000)).toEqual([
      500_000, 500_000, 500_000, 600_000, 700_000, 700_000, 700_000,
    ]);
    reader.close();
  });

  it('tries once more in software when the decoder fails', async () => {
    FakeDecoder.failAt = { timestamp: 1_500_000, acceleration: 'no-preference' };
    const reader = readerOf(new FakeDemuxer(regular(10, 100)));
    await reader.seek(0);
    expect(await read(reader, 0, 3_000_000)).toEqual(range(0, 3_000_000));
    expect(FakeDecoder.created.map((config) => config.hardwareAcceleration)).toEqual([
      'no-preference',
      'prefer-software',
    ]);
    reader.close();
  });

  it('reports a recording that cannot be decoded', async () => {
    FakeDecoder.failAt = { timestamp: 500_000 };
    const reader = readerOf(new FakeDemuxer(regular(10, 100)));
    await expect(read(reader, 0, 3_000_000)).rejects.toMatchObject({ code: 'corrupt' });
    expect(FakeDecoder.created).toHaveLength(2);
    reader.close();
  });

  it('tries in software when the decoder refuses the settings', async () => {
    FakeDecoder.refuse = ['no-preference'];
    const reader = readerOf(new FakeDemuxer(regular(10, 100)));
    await reader.seek(0);
    expect(await read(reader, 0, 500_000)).toEqual(range(0, 500_000));
    expect(FakeDecoder.created.map((config) => config.hardwareAcceleration)).toEqual([
      'prefer-software',
    ]);
    reader.close();
  });

  it('says the browser cannot decode when no decoder takes the settings', async () => {
    FakeDecoder.refuse = ['no-preference', 'prefer-software'];
    const signal = abort.controller.signal;
    const listen = vi.spyOn(signal, 'addEventListener');
    const remove = vi.fn();
    listen.mockImplementation((_type, _listener, options) => {
      (options as AddEventListenerOptions).signal?.addEventListener('abort', remove);
    });
    const reader = readerOf(new FakeDemuxer(regular(10, 100)));
    await reader.seek(0);
    await expect(reader.frameAt(0, STEP)).rejects.toMatchObject({ code: 'unsupported' });
    reader.close();
    // Each failed run stopped listening for the abort.
    expect(remove).toHaveBeenCalledTimes(listen.mock.calls.length);
  });

  it('treats a decoder that stops giving pictures as failed, and tries in software', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    try {
      FakeDecoder.stuck = ['no-preference'];
      const reader = readerOf(new FakeDemuxer(regular(10, 100)));
      const shown = read(reader, 0, 500_000);
      await vi.advanceTimersByTimeAsync(9_000);
      expect(FakeDecoder.created).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(3_000);
      expect(await shown).toEqual(range(0, 500_000));
      expect(FakeDecoder.created.map((config) => config.hardwareAcceleration)).toEqual([
        'no-preference',
        'prefer-software',
      ]);
      reader.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not count waiting for the network as a stopped decoder', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    try {
      const demuxer = new FakeDemuxer(regular(10, 100));
      const packets = demuxer.packets.bind(demuxer);
      let arrive = (): void => undefined;
      const arrived = new Promise<void>((resolve) => (arrive = resolve));
      demuxer.packets = async function* (kind, from, to, signal) {
        for await (const packet of packets(kind, from, to, signal)) {
          if (packet.timestamp === 300_000) await arrived;
          yield packet;
        }
      };
      const reader = readerOf(demuxer);
      const shown = read(reader, 0, 600_000);
      await vi.advanceTimersByTimeAsync(60_000);
      arrive();
      expect(await shown).toEqual(range(0, 600_000));
      expect(FakeDecoder.created).toHaveLength(1);
      reader.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes on errors of the source without trying again', async () => {
    const demuxer = new FakeDemuxer(regular(10, 100));
    const failure = new MediaError('network', 'offline');
    demuxer.packets = async function* () {
      throw failure;
    };
    const reader = readerOf(demuxer);
    await expect(reader.frameAt(0, STEP)).rejects.toBe(failure);
    expect(FakeDecoder.created).toHaveLength(1);
    reader.close();
  });

  it('stops waiting when aborted', async () => {
    const demuxer = new FakeDemuxer(regular(10, 100));
    demuxer.packets = async function* () {
      await new Promise(() => undefined);
    };
    const reader = readerOf(demuxer);
    const frame = reader.frameAt(0, STEP);
    abort.controller.abort();
    await expect(frame).rejects.toMatchObject({ name: 'AbortError' });
    reader.close();
  });
});
