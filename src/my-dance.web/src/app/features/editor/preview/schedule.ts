/** Decisions of the preview that do not need a browser. */

import { Clip } from '../model/project';
import { TimelineEntry } from '../model/timeline';

/**
 * Seeks go this far into a frame. Media times are rounded to milliseconds, so a frame may start
 * slightly after its exact time. The export allows the same difference.
 */
const FRAME_TOLERANCE = 0.001;
/** Timeline seconds before a cut at which the video after it is loaded. */
const LOOK_AHEAD = 10;
const MAX_PREPARED = 2;

/** Where to seek to see `sourceTime`. `out` itself is not part of a clip: there the last frame shows. */
export function seekTarget(clip: Clip, sourceTime: number): number {
  const last = Math.max(clip.out, sourceTime) - FRAME_TOLERANCE;
  return Math.max(0, Math.min(sourceTime + FRAME_TOLERANCE, last));
}

/** True when a video at this source time has played the whole clip. */
export function isPastClip(clip: Clip, sourceTime: number): boolean {
  return sourceTime >= clip.out - FRAME_TOLERANCE;
}

/** True when playback can run on from one clip into the next, as after a split. */
export function continues(clip: Clip, next: Clip): boolean {
  return clip.sourceId === next.sourceId && Math.abs(next.in - clip.out) < 1e-6;
}

/** The next clips that start with a jump and are near enough to get ready for. */
export function upcomingJumps(
  entries: readonly TimelineEntry[],
  index: number,
  time: number,
): Clip[] {
  const jumps: Clip[] = [];
  for (let i = index + 1; i < entries.length && jumps.length < MAX_PREPARED; i++) {
    if (entries[i].start - time > LOOK_AHEAD) break;
    if (!continues(entries[i - 1].clip, entries[i].clip)) jumps.push(entries[i].clip);
  }
  return jumps;
}

export interface SlotUse {
  readonly sourceId: string | null;
  readonly target: number;
  readonly lastUsed: number;
}

/**
 * Picks the free slot that reaches a position with the least work: one that is already there, one
 * with the same source, an empty one, or else the one used longest ago.
 */
export function pickSlot<T extends SlotUse>(
  free: readonly T[],
  sourceId: string,
  target: number,
  preferred: T | null = null,
): T | undefined {
  const cost = (slot: T) => {
    if (slot.sourceId === sourceId && slot.target === target) return 0;
    if (slot.sourceId === sourceId) return slot === preferred ? 1 : 2;
    return slot.sourceId === null ? 3 : 4;
  };
  return [...free].sort((a, b) => cost(a) - cost(b) || a.lastUsed - b.lastUsed).at(0);
}
