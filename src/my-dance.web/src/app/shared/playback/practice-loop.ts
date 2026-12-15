/**
 * Repeating a part of a recording, for learning steps. Plain TypeScript without Angular, so it can
 * be tested with a fake video and used by any player.
 */

/** A shorter part cannot be seen, let alone learned. */
export const MIN_LOOP_SECONDS = 0.1;
/**
 * A loop starts again this close to its end. Frames come every 17 to 40 ms, so without it the
 * frame after the end would show for a moment.
 */
export const LOOP_END_TOLERANCE = 0.03;

/** Seconds in the recording. `start` is always before `end`. */
export interface LoopRange {
  readonly start: number;
  readonly end: number;
}

/** False before the metadata is in, and for a live stream. */
export function isUsableDuration(duration: number): boolean {
  return Number.isFinite(duration) && duration >= MIN_LOOP_SECONDS;
}

/** The whole recording. */
export function fullRange(duration: number): LoopRange {
  return { start: 0, end: usable(duration) };
}

/**
 * Puts the start at `time`. When that is at or after the end, the end moves to the end of the
 * recording, so the start is where it was asked for.
 */
export function setLoopStart(range: LoopRange, time: number, duration: number): LoopRange {
  const length = usable(duration);
  if (!Number.isFinite(time)) return fitLoop(range, length);
  const start = clamp(time, 0, Math.max(0, length - MIN_LOOP_SECONDS));
  const end = range.end - start >= MIN_LOOP_SECONDS ? Math.min(range.end, length) : length;
  return { start, end: Math.max(end, Math.min(length, start + MIN_LOOP_SECONDS)) };
}

/** Puts the end at `time`. When that is at or before the start, the start moves to 0. */
export function setLoopEnd(range: LoopRange, time: number, duration: number): LoopRange {
  const length = usable(duration);
  if (!Number.isFinite(time)) return fitLoop(range, length);
  const end = clamp(time, Math.min(length, MIN_LOOP_SECONDS), length);
  const start = end - range.start >= MIN_LOOP_SECONDS ? Math.max(0, range.start) : 0;
  return { start: Math.min(start, Math.max(0, end - MIN_LOOP_SECONDS)), end };
}

/** Keeps a range inside a recording of `duration` seconds, for example after it has loaded. */
export function fitLoop(range: LoopRange, duration: number): LoopRange {
  const length = usable(duration);
  const end = clamp(Number.isFinite(range.end) ? range.end : length, 0, length);
  const start = clamp(Number.isFinite(range.start) ? range.start : 0, 0, end);
  if (end - start >= MIN_LOOP_SECONDS) return { start, end };
  // Too short: keep the start if there is room after it, otherwise end at the end.
  return start + MIN_LOOP_SECONDS <= length
    ? { start, end: start + MIN_LOOP_SECONDS }
    : { start: Math.max(0, length - MIN_LOOP_SECONDS), end: length };
}

/** True when playback at `time` has reached the end of the loop, or has gone past it. */
export function shouldRestart(
  time: number,
  range: LoopRange,
  tolerance = LOOP_END_TOLERANCE,
): boolean {
  return Number.isFinite(time) && time >= range.end - tolerance;
}

/** Whether a time is inside the range, with the same tolerance at the end as `shouldRestart`. */
export function isInLoop(time: number, range: LoopRange, tolerance = LOOP_END_TOLERANCE): boolean {
  return time >= range.start - tolerance && time < range.end - tolerance;
}

/** The parts of a <video> element the loop uses. */
export interface LoopMedia {
  currentTime: number;
  readonly paused: boolean;
  /** While true, reported times can still be from before the seek. */
  readonly seeking: boolean;
  play(): Promise<void> | void;
  pause(): void;
}

export interface LoopSettings {
  readonly enabled: boolean;
  readonly range: LoopRange;
}

/**
 * Sends playback back to the start of the loop. Feed it the time of every shown frame
 * (requestVideoFrameCallback) or every `timeupdate`, and the `ended` event.
 */
export class LoopRunner {
  private settings: LoopSettings = { enabled: false, range: { start: 0, end: 0 } };

  constructor(private readonly media: LoopMedia) {}

  get enabled(): boolean {
    return this.settings.enabled;
  }

  configure(settings: LoopSettings): void {
    this.settings = settings;
  }

  /** While playing: starts the loop again at its end. Paused or seeking, nothing moves. */
  check(time: number): void {
    if (!this.settings.enabled || this.media.paused || this.media.seeking) return;
    if (shouldRestart(time, this.settings.range)) this.restart();
  }

  /** The recording itself ended. A loop that ends there goes on. */
  ended(): void {
    if (this.settings.enabled) this.restart();
  }

  private restart(): void {
    this.media.currentTime = this.settings.range.start;
    if (this.media.paused) void this.playQuietly();
  }

  /** A refused play() (autoplay rules) leaves the video paused, which the player shows anyway. */
  private async playQuietly(): Promise<void> {
    try {
      await this.media.play();
    } catch {
      // Nothing to do: the video stays paused.
    }
  }
}

function usable(duration: number): number {
  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
