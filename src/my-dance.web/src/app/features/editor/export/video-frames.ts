import { EncodedPacket, MediaDemuxer, MediaError } from '../media/media-types';
import { Wake } from './wake';

/** Microseconds. WebM rounds times to milliseconds, so a frame may seem to start slightly late. */
const TOLERANCE = 1000;
const MAX_QUEUED_PACKETS = 6;
/** Open frames are large, and hardware decoders have only a few of them. */
const MAX_OPEN_FRAMES = 6;
/**
 * A decoder that holds work but gives no picture for this long has stopped; it is then treated as failed. The
 * slowest decoder seen needs well under a second per picture.
 */
const STALL_MS = 10_000;
const STALL_CHECK_MS = 1000;
/** More packets than this without a picture is not explained by hidden frames or reordering. */
const MAX_PACKETS_WITHOUT_PICTURE = 16;

/**
 * Index of the frame to show at `time`: the newest one that has started, or the first one when none has.
 * `shown` is the time of the frame shown before, `step` the source time between two frames of the result.
 */
export function pickFrame(
  timestamps: readonly number[],
  time: number,
  step: number,
  shown: number | null,
): number {
  let pick = 0;
  while (pick + 1 < timestamps.length && timestamps[pick + 1] <= time + TOLERANCE) pick++;
  if (pick === 0 || shown === null) return pick;

  // When source and result have nearly the same frame rate, rounded times make frames come just
  // before or just after their turn. Skipping and repeating them in turns would look jerky.
  const previous = timestamps[pick - 1];
  const isBarelyDue = timestamps[pick] > time - TOLERANCE;
  const isSamePace = timestamps[pick] - previous > 0.75 * step;
  return previous > shown && isBarelyDue && isSamePace ? pick - 1 : pick;
}

/** Decodes a source from one key frame on, a few frames ahead of what was asked for. */
class DecodeRun {
  /** Oldest first. Those that can no longer be picked are closed as soon as possible. */
  readonly frames: VideoFrame[] = [];
  /** Time of the newest packet given to the decoder. */
  reached = -Infinity;
  error: unknown = null;
  decoderFailed = false;

  private readonly decoder: VideoDecoder;
  private readonly stop = new AbortController();
  private readonly wake = new Wake();
  private ended = false;
  private flushing = false;
  private packetsWithoutPicture = 0;
  private lastPicture = 0;
  private waitingSince = 0;

  constructor(
    private readonly demuxer: MediaDemuxer,
    private wanted: number,
    hardwareAcceleration: HardwareAcceleration,
    private readonly signal: AbortSignal,
  ) {
    const abort = () => this.fail(signal.reason, false);
    signal.addEventListener('abort', abort, { signal: this.stop.signal });
    this.decoder = new VideoDecoder({
      output: (frame) => this.receive(frame),
      error: (error) => this.fail(error, true),
    });
    this.decoder.addEventListener('dequeue', this.wake.notify);
    try {
      this.decoder.configure({ ...demuxer.video.decoderConfig, hardwareAcceleration });
    } catch (error) {
      this.fail(error, true);
      return;
    }
    void this.decode(wanted);
  }

  /** Waits until the frame for `time` is certain, or until nothing more will come. */
  async reach(time: number): Promise<void> {
    this.wanted = time;
    this.dropOldFrames();
    this.wake.notify();
    // Only while somebody waits: otherwise the decoder may wait for us to give back frames.
    this.waitingSince = performance.now();
    const watchdog = setInterval(() => this.checkStall(), STALL_CHECK_MS);
    try {
      await this.wake.until(() => {
        const newest = this.frames.at(-1);
        const isCertain = newest !== undefined && newest.timestamp > time + TOLERANCE;
        return this.isOver || isCertain;
      });
    } finally {
      clearInterval(watchdog);
    }
  }

  close(): void {
    this.stop.abort();
    if (this.decoder.state !== 'closed') this.decoder.close();
    for (const frame of this.frames.splice(0)) frame.close();
    this.wake.notify();
  }

  private get isOver(): boolean {
    return this.ended || this.error !== null || this.stop.signal.aborted;
  }

  private async decode(from: number): Promise<void> {
    try {
      const signal = AbortSignal.any([this.signal, this.stop.signal]);
      for await (const packet of this.demuxer.packets('video', from, Infinity, signal)) {
        await this.wake.until(() => this.isOver || this.hasRoom());
        if (this.isOver) return;
        this.reached = Math.max(this.reached, packet.timestamp);
        this.feed(packet);
      }
      this.flushing = true;
      await this.decoder.flush().catch((error: unknown) => this.fail(error, true));
      this.flushing = false;
      this.ended = true;
    } catch (error) {
      this.fail(error, false);
    }
    this.wake.notify();
  }

  private hasRoom(): boolean {
    return (
      this.decoder.decodeQueueSize < MAX_QUEUED_PACKETS && this.frames.length < MAX_OPEN_FRAMES
    );
  }

  private feed({ data, timestamp, duration, isKey }: EncodedPacket): void {
    try {
      const type = isKey ? 'key' : 'delta';
      const init = { type, timestamp, data, duration: duration ?? undefined } as const;
      this.decoder.decode(new EncodedVideoChunk(init as EncodedVideoChunkInit));
      this.packetsWithoutPicture++;
    } catch (error) {
      this.fail(error, true);
    }
  }

  private receive(frame: VideoFrame): void {
    this.packetsWithoutPicture = 0;
    this.lastPicture = performance.now();
    if (this.stop.signal.aborted) {
      frame.close();
      return;
    }
    this.frames.push(frame);
    this.dropOldFrames();
    this.wake.notify();
  }

  /** Two started frames are kept, because `pickFrame` may take the one before the newest. */
  private dropOldFrames(): void {
    while (this.frames.length > 2 && this.frames[2].timestamp <= this.wanted + TOLERANCE) {
      this.frames.shift()?.close();
    }
  }

  /** Waiting for the network is fine; a decoder that has work and gives nothing is not. */
  private checkStall(): void {
    const hasWork =
      this.flushing ||
      this.decoder.decodeQueueSize > 0 ||
      this.packetsWithoutPicture > MAX_PACKETS_WITHOUT_PICTURE;
    const quietFor = performance.now() - Math.max(this.lastPicture, this.waitingSince);
    if (hasWork && quietFor > STALL_MS) {
      this.fail(new DOMException('The decoder stopped giving pictures', 'TimeoutError'), true);
    }
  }

  private fail(error: unknown, byDecoder: boolean): void {
    if (this.isOver) return;
    this.error = error;
    this.decoderFailed = byDecoder;
    this.wake.notify();
  }
}

/** Gives the frames of one source at chosen times. All times are microseconds. */
export class VideoFrameReader {
  private run: DecodeRun | null = null;
  private shown: number | null = null;
  private hardwareAcceleration: HardwareAcceleration = 'no-preference';

  constructor(
    private readonly demuxer: MediaDemuxer,
    private readonly signal: AbortSignal,
  ) {}

  /** Moves to the first time of a clip. Continues decoding when that is less work than a jump. */
  async seek(time: number): Promise<void> {
    this.shown = null;
    if (!(await this.canContinue(time))) this.restart(time);
  }

  /**
   * The frame stays open until the next call and must not be closed by the caller. Times must not go
   * back without a `seek`. Past the end of the source its last frame stays.
   */
  async frameAt(time: number, step: number): Promise<VideoFrame> {
    while (true) {
      this.signal.throwIfAborted();
      const run = this.run ?? this.restart(time);
      await run.reach(time);
      if (run.error !== null) {
        if (!run.decoderFailed) throw run.error;
        if (this.hardwareAcceleration === 'prefer-software') throw decoderError(run.error);
        this.hardwareAcceleration = 'prefer-software';
        this.restart(time);
        continue;
      }
      const { frames } = run;
      const timestamps = frames.map((frame) => frame.timestamp);
      const pick = pickFrame(timestamps, time, step, this.shown);
      for (const frame of frames.splice(0, pick)) frame.close();
      const frame = frames.at(0);
      if (!frame) throw new MediaError('corrupt', 'The video has no pictures');
      this.shown = frame.timestamp;
      return frame;
    }
  }

  close(): void {
    this.run?.close();
    this.run = null;
  }

  private restart(time: number): DecodeRun {
    this.close();
    this.run = new DecodeRun(this.demuxer, time, this.hardwareAcceleration, this.signal);
    return this.run;
  }

  private async canContinue(time: number): Promise<boolean> {
    const run = this.run;
    const oldest = run?.frames.at(0);
    if (!run || run.error !== null || !oldest || oldest.timestamp > time) return false;
    // A jump starts at this key frame. If decoding is already past it, a jump only repeats work.
    for await (const key of this.demuxer.packets('video', time, time, this.signal)) {
      return key.timestamp <= run.reached;
    }
    return false;
  }
}

/** What a failed VideoDecoder or AudioDecoder means for the user. */
export function decoderError(error: unknown): MediaError {
  // Not `instanceof Error`: a DOMException is not one everywhere (jsdom, older WebKit).
  const isUnsupported = (error as { name?: unknown } | null)?.name === 'NotSupportedError';
  return isUnsupported
    ? new MediaError('unsupported', 'This browser cannot decode the recording', { cause: error })
    : new MediaError('corrupt', 'A part of the recording cannot be decoded', { cause: error });
}
