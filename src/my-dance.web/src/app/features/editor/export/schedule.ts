import { Clip, EditorProject } from '../model/project';
import { layout, projectDuration } from '../model/timeline';

export interface ClipSlot {
  readonly clip: Clip;
  /** Where the clip starts on the timeline, in seconds. */
  readonly start: number;
  /** Units of the result (frames or samples); `to` is the `from` of the next clip. */
  readonly from: number;
  readonly to: number;
}

/**
 * Divides the result into clips. Every boundary is rounded from its place on the whole timeline, so
 * rounding errors do not add up and sound and picture stay together.
 */
export function schedule(project: EditorProject, unitsPerSecond: number): ClipSlot[] {
  return layout(project).map(({ clip, start, end }) => ({
    clip,
    start,
    from: Math.round(start * unitsPerSecond),
    to: Math.round(end * unitsPerSecond),
  }));
}

export function frameCount(project: EditorProject): number {
  return Math.round(projectDuration(project) * project.output.fps);
}

/** Source time in seconds of one frame of the result. */
export function sourceTimeOf({ clip, start }: ClipSlot, frame: number, fps: number): number {
  // Rounding can put a clip's first frame a little before the clip.
  const time = clip.in + (frame / fps - start) * clip.speed;
  return Math.min(clip.out, Math.max(clip.in, time));
}
