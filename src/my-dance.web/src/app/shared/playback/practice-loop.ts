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
/** The longest wait before the next repeat, in whole seconds. */
export const MAX_LOOP_PAUSE_SECONDS = 10;
/** The waits on offer: none, then every second up to the longest. */
export const LOOP_PAUSE_CHOICES: readonly number[] = Array.from(
  { length: MAX_LOOP_PAUSE_SECONDS + 1 },
  (_, seconds) => seconds,
);

/** Differences of seconds such as 8 - 7.9 come out a hair under 0.1. */
const EPSILON = 1e-9;

/** Whether `start` to `end` is a part that can be seen, allowing for rounding. */
export function isLongEnough(start: number, end: number): boolean {
  return end - start >= MIN_LOOP_SECONDS - EPSILON;
}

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
  const end = isLongEnough(start, range.end) ? Math.min(range.end, length) : length;
  return {
    start,
    end: isLongEnough(start, end) ? end : Math.min(length, start + MIN_LOOP_SECONDS),
  };
}

/** Puts the end at `time`. When that is at or before the start, the start moves to 0. */
export function setLoopEnd(range: LoopRange, time: number, duration: number): LoopRange {
  const length = usable(duration);
  if (!Number.isFinite(time)) return fitLoop(range, length);
  const end = clamp(time, Math.min(length, MIN_LOOP_SECONDS), length);
  const start = isLongEnough(range.start, end) ? Math.max(0, range.start) : 0;
  return { start, end };
}

/** Slides the whole range by `delta` seconds, keeping its length, and stops at either end. */
export function moveLoop(range: LoopRange, delta: number, duration: number): LoopRange {
  const length = usable(duration);
  const fitted = fitLoop(range, length);
  if (!Number.isFinite(delta)) return fitted;
  const size = fitted.end - fitted.start;
  const start = clamp(fitted.start + delta, 0, Math.max(0, length - size));
  return { start, end: start + size };
}

/** How far an edge can go: the start up to the end, the end from the start, less the shortest part. */
export function loopEdgeBounds(
  range: LoopRange,
  part: 'start' | 'end',
  duration: number,
): { min: number; max: number } {
  const length = usable(duration);
  return part === 'start'
    ? { min: 0, max: Math.max(0, range.end - MIN_LOOP_SECONDS) }
    : { min: Math.min(length, range.start + MIN_LOOP_SECONDS), max: length };
}

/** Puts one edge at `time` without letting it cross the other. */
export function dragLoopEdge(
  range: LoopRange,
  part: 'start' | 'end',
  time: number,
  duration: number,
): LoopRange {
  return part === 'start'
    ? setLoopStart(range, Math.min(time, range.end - MIN_LOOP_SECONDS), duration)
    : setLoopEnd(range, Math.max(time, range.start + MIN_LOOP_SECONDS), duration);
}

/** The part between two moments, whichever comes first, and not shorter than the shortest part. */
export function loopBetween(a: number, b: number, duration: number): LoopRange {
  return fitLoop({ start: Math.min(a, b), end: Math.max(a, b) }, duration);
}

/** The quick loop around the playhead: how long it is, in seconds. */
export const QUICK_LOOP_SECONDS = 5;

/**
 * `seconds` from `time` on. Near the end of the recording the part starts earlier instead of
 * getting shorter.
 */
export function loopFrom(time: number, seconds: number, duration: number): LoopRange {
  const length = usable(duration);
  const size = clamp(seconds, MIN_LOOP_SECONDS, Math.max(MIN_LOOP_SECONDS, length));
  const start = clamp(Number.isFinite(time) ? time : 0, 0, Math.max(0, length - size));
  return fitLoop({ start, end: start + size }, length);
}

/** Keeps a range inside a recording of `duration` seconds, for example after it has loaded. */
export function fitLoop(range: LoopRange, duration: number): LoopRange {
  const length = usable(duration);
  const end = clamp(Number.isFinite(range.end) ? range.end : length, 0, length);
  const start = clamp(Number.isFinite(range.start) ? range.start : 0, 0, end);
  if (isLongEnough(start, end)) return { start, end };
  // Too short: keep the start if there is room after it, otherwise end at the end.
  return isLongEnough(start, length)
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

/** Whole seconds from 0 to MAX_LOOP_PAUSE_SECONDS; 0 for anything that is not a number. */
export function clampPause(seconds: number): number {
  if (!Number.isFinite(seconds)) return 0;
  return clamp(Math.round(seconds), 0, MAX_LOOP_PAUSE_SECONDS);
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
  /** Seconds the video stands still at the start of the loop before it plays it again. */
  readonly pauseSeconds?: number;
}

/** The wait before the next repeat, for a countdown. */
export interface LoopWait {
  readonly waiting: boolean;
  /** Whole seconds until the loop plays again; 0 when not waiting. */
  readonly secondsLeft: number;
}

const NOT_WAITING: LoopWait = { waiting: false, secondsLeft: 0 };

/**
 * Sends playback back to the start of the loop, after a pause when one is set: the video stands
 * at the start of the loop and counts down, then plays again. Feed it the time of every shown
 * frame (requestVideoFrameCallback) or every `timeupdate`, and the `ended` event. Anything the
 * person does to playback meanwhile should end the wait with `cancelWait()`.
 */
export class LoopRunner {
  private settings: LoopSettings = { enabled: false, range: { start: 0, end: 0 } };
  private wait: LoopWait = NOT_WAITING;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly media: LoopMedia,
    private readonly waitChanged: (wait: LoopWait) => void = () => undefined,
  ) {}

  get enabled(): boolean {
    return this.settings.enabled;
  }

  get waiting(): boolean {
    return this.wait.waiting;
  }

  configure(settings: LoopSettings): void {
    this.settings = settings;
    if (!settings.enabled) this.cancelWait();
  }

  /** While playing: starts the loop again at its end. Paused, seeking or waiting, nothing moves. */
  check(time: number): void {
    if (!this.settings.enabled || this.wait.waiting) return;
    if (this.media.paused || this.media.seeking) return;
    if (shouldRestart(time, this.settings.range)) this.restart();
  }

  /** The recording itself ended. A loop that ends there goes on. */
  ended(): void {
    if (this.settings.enabled && !this.wait.waiting) this.restart();
  }

  /** Ends the wait and plays the loop now. */
  skipWait(): void {
    if (!this.wait.waiting) return;
    this.cancelWait();
    this.media.currentTime = this.settings.range.start;
    void this.playQuietly();
  }

  /** Ends the wait and leaves the video where it is, paused. */
  cancelWait(): void {
    if (!this.wait.waiting) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.setWait(NOT_WAITING);
  }

  /** For a player that goes away during a wait. */
  dispose(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /**
   * True when a seek to `time` during the wait came from somewhere else than the loop, which
   * itself only goes to the start.
   */
  isForeignSeek(time: number): boolean {
    return this.wait.waiting && Math.abs(time - this.settings.range.start) > LOOP_END_TOLERANCE;
  }

  private restart(): void {
    const pause = clampPause(this.settings.pauseSeconds ?? 0);
    this.media.currentTime = this.settings.range.start;
    if (pause === 0) {
      if (this.media.paused) void this.playQuietly();
      return;
    }
    this.media.pause();
    this.setWait({ waiting: true, secondsLeft: pause });
    this.tick();
  }

  private tick(): void {
    this.timer = setTimeout(() => {
      const secondsLeft = this.wait.secondsLeft - 1;
      if (secondsLeft > 0) {
        this.setWait({ waiting: true, secondsLeft });
        this.tick();
        return;
      }
      this.timer = undefined;
      // Not waiting any more before play(), so its `play` event does not look like the person's.
      this.setWait(NOT_WAITING);
      void this.playQuietly();
    }, 1000);
  }

  private setWait(wait: LoopWait): void {
    this.wait = wait;
    this.waitChanged(wait);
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
