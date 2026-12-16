/**
 * How long one frame of a recording lasts, for the frame step. A <video> does not say, so it is
 * worked out from what requestVideoFrameCallback reports while it plays. Plain TypeScript.
 */

/** Until playback has shown a few frames. Most phone recordings are 30 frames per second. */
export const DEFAULT_FRAME_SECONDS = 1 / 30;

/** What requestVideoFrameCallback reports about a frame. */
export interface FrameReport {
  readonly mediaTime: number;
  readonly presentedFrames: number;
}

const COMMON_RATES = [24, 25, 30, 48, 50, 60, 120];
const SNAP = 0.03;
const SHORTEST = 1 / 121;
const LONGEST = 1 / 10;

/**
 * The frame length between two reports, snapped to a common frame rate when it is close to one.
 * Null when the reports do not tell, as after a seek or a dropped frame.
 */
export function frameSecondsBetween(before: FrameReport, after: FrameReport): number | null {
  // Only neighbours: a dropped frame is not counted, which would make the frame look longer.
  if (after.presentedFrames - before.presentedFrames !== 1) return null;
  const seconds = after.mediaTime - before.mediaTime;
  if (!(seconds >= SHORTEST && seconds <= LONGEST)) return null;
  const rate = 1 / seconds;
  const common = COMMON_RATES.find((candidate) => Math.abs(rate - candidate) / candidate < SNAP);
  return common ? 1 / common : seconds;
}

/**
 * The position `frames` frames away from `time`, inside the recording. Lands in the middle of a
 * frame, so rounding in the browser cannot show the one next to it.
 */
export function frameStep(
  time: number,
  frames: number,
  frameSeconds: number,
  duration: number,
): number {
  const current = Number.isFinite(time) ? time : 0;
  const index = Math.floor(current / frameSeconds + 1e-6) + frames;
  const target = (index + 0.5) * frameSeconds;
  const end = Number.isFinite(duration) ? duration : Math.max(target, 0);
  return Math.min(end, Math.max(0, target));
}
