/**
 * Playback speed: the same limits in the editor, where it belongs to a clip, and in the player,
 * where it is only how fast the recording plays. Plain TypeScript without Angular.
 */

/** Browsers keep the pitch between these, and slower is no longer recognisable as dance. */
export const MIN_PLAYBACK_RATE = 0.25;
export const MAX_PLAYBACK_RATE = 2;
export const NORMAL_PLAYBACK_RATE = 1;
/** One press of Slower or Faster. */
export const PLAYBACK_RATE_STEP = 0.05;
export const PLAYBACK_RATE_PRESETS: readonly number[] = [0.25, 0.5, 0.75, 1, 1.5, 2];

/** Inside the limits and rounded to hundredths. Null when there is no usable value. */
export function clampRate(rate: number): number | null {
  if (!Number.isFinite(rate)) return null;
  return round(Math.min(MAX_PLAYBACK_RATE, Math.max(MIN_PLAYBACK_RATE, rate)));
}

/**
 * The next speed on the grid of PLAYBACK_RATE_STEP, slower for -1 and faster for 1. A speed
 * between two steps, such as 0.93, goes to the nearest one in that direction.
 */
export function stepRate(rate: number, direction: -1 | 1): number {
  const current = clampRate(rate) ?? NORMAL_PLAYBACK_RATE;
  const steps = current / PLAYBACK_RATE_STEP;
  // The small amount keeps 0.15 / 0.05 = 2.9999999999999996 on its step.
  const onGrid = Math.abs(steps - Math.round(steps)) < 1e-6;
  const index = onGrid
    ? Math.round(steps) + direction
    : direction > 0
      ? Math.ceil(steps)
      : Math.floor(steps);
  return clampRate(index * PLAYBACK_RATE_STEP) ?? NORMAL_PLAYBACK_RATE;
}

/** "0.75x" */
export function rateLabel(rate: number): string {
  return `${round(rate)}x`;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
