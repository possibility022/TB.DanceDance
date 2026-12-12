/** Maps between seconds on the timeline and seconds in a source. */

import { AspectRatio, Caption, Clip, EditorProject, OutputSettings } from './project';

export interface TimelineEntry {
  readonly clip: Clip;
  readonly index: number;
  /** Timeline seconds. `end` is exactly the `start` of the next entry. */
  readonly start: number;
  readonly end: number;
}

export interface TimelinePosition {
  readonly entry: TimelineEntry;
  readonly sourceTime: number;
}

/**
 * Times this close to a boundary count as being on it. Frame times (n / fps) and summed clip
 * lengths rarely land on the same float, and one microsecond is the precision of media timestamps.
 */
const BOUNDARY_TOLERANCE = 1e-6;

const ASPECT: Record<AspectRatio, readonly [width: number, height: number]> = {
  '16:9': [16, 9],
  '9:16': [9, 16],
  '1:1': [1, 1],
  '4:3': [4, 3],
};

export function clipDuration(clip: Clip): number {
  return (clip.out - clip.in) / clip.speed;
}

export function projectDuration(project: EditorProject): number {
  return layout(project).at(-1)?.end ?? 0;
}

export function layout(project: EditorProject): TimelineEntry[] {
  let start = 0;
  return project.clips.map((clip, index) => {
    const entry = { clip, index, start, end: start + clipDuration(clip) };
    start = entry.end;
    return entry;
  });
}

/**
 * The clip and source time shown at a timeline time. A boundary belongs to the next clip.
 * Times outside the project give its first or last moment. Null when there are no clips.
 */
export function locate(project: EditorProject, t: number): TimelinePosition | null {
  if (Number.isNaN(t)) return null;
  const entries = layout(project);
  const entry = entries.filter((e) => e.start <= t + BOUNDARY_TOLERANCE).at(-1) ?? entries.at(0);
  if (!entry) return null;
  const { clip, start, end } = entry;
  if (t >= end - BOUNDARY_TOLERANCE) return { entry, sourceTime: clip.out };
  const offset = Math.max(0, t - start) * clip.speed;
  return { entry, sourceTime: Math.min(clip.out, clip.in + offset) };
}

/** Source times outside the clip give the clip's edge. */
export function clipTimeToTimeline(entry: TimelineEntry, sourceTime: number): number {
  const { clip, start, end } = entry;
  if (sourceTime <= clip.in) return start;
  if (sourceTime >= clip.out) return end;
  return Math.min(end, start + (sourceTime - clip.in) / clip.speed);
}

/** A caption disappears at its end time, except at the clip's end, so the last frame keeps it. */
export function visibleCaptions(clip: Clip, sourceTime: number): Caption[] {
  const t = Math.min(clip.out, Math.max(clip.in, sourceTime));
  return clip.captions.filter(
    (c) => c.start <= t && c.start < clip.out && (t < c.end || c.end === clip.out),
  );
}

/** Even numbers, because video encoders need them. */
export function outputSize(output: OutputSettings): { width: number; height: number } {
  const [w, h] = ASPECT[output.aspect];
  const scale = output.quality / Math.min(w, h);
  return { width: toEven(w * scale), height: toEven(h * scale) };
}

export function frameDuration(output: OutputSettings): number {
  return 1 / output.fps;
}

/** "m:ss.d", or "h:mm:ss.d" from one hour. Rounds down, like a clock. */
export function formatTime(seconds: number): string {
  // The small addition keeps 2.3 from showing as 2.2.
  const tenths = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds * 10 + 1e-5)) : 0;
  const whole = Math.floor(tenths / 10);
  const h = Math.floor(whole / 3600);
  const m = Math.floor(whole / 60) % 60;
  const rest = `${String(whole % 60).padStart(2, '0')}.${tenths % 10}`;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}

function toEven(value: number): number {
  return Math.round(value / 2) * 2;
}
