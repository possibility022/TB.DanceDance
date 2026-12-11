/** Pure edit operations. Each returns the same project reference when nothing changes. */

import {
  Caption,
  Clip,
  EditorProject,
  MAX_CAPTION_LENGTH,
  MAX_SPEED,
  MAX_ZOOM,
  MIN_CLIP_SECONDS,
  MIN_SPEED,
  MIN_ZOOM,
  OutputSettings,
  ProjectSource,
  Rotation,
} from './project';

export type IdFactory = () => string;

export interface TrimPatch {
  readonly in?: number;
  readonly out?: number;
}

export type ClipPatch = Partial<
  Pick<Clip, 'speed' | 'volume' | 'muted' | 'mirrored' | 'rotation' | 'zoom' | 'panX' | 'panY'>
>;

export type CaptionPatch = Partial<Omit<Caption, 'id'>>;

export interface TimeRange {
  readonly start: number;
  readonly end: number;
}

/** Absorbs floating point noise: 0.5 - 0.4 is slightly less than 0.1. */
export const TIME_TOLERANCE = 1e-9;

const CLIP_LIMITS = {
  speed: [MIN_SPEED, MAX_SPEED],
  volume: [0, 1],
  zoom: [MIN_ZOOM, MAX_ZOOM],
  panX: [-1, 1],
  panY: [-1, 1],
} as const;

// --- Project ---

export function createProject(id: string, name: string): EditorProject {
  return {
    version: 1,
    id,
    name,
    sources: [],
    clips: [],
    output: { aspect: '16:9', quality: 720, fps: 30 },
  };
}

export function renameProject(project: EditorProject, name: string): EditorProject {
  return withChanges(project, { name });
}

export function updateOutput(
  project: EditorProject,
  patch: Partial<OutputSettings>,
): EditorProject {
  return withChanges(project, { output: withChanges(project.output, patch) });
}

// --- Sources ---

export function addSource(project: EditorProject, source: ProjectSource): EditorProject {
  if (project.sources.some((s) => s.id === source.id)) return project;
  return { ...project, sources: [...project.sources, source] };
}

export function removeSourceAndClips(project: EditorProject, sourceId: string): EditorProject {
  const sources = project.sources.filter((s) => s.id !== sourceId);
  const clips = project.clips.filter((c) => c.sourceId !== sourceId);
  if (sources.length === project.sources.length && clips.length === project.clips.length) {
    return project;
  }
  return { ...project, sources, clips };
}

// --- Clips ---

/** A clip with the whole source and default settings. */
export function createClip(id: string, source: ProjectSource): Clip {
  return {
    id,
    sourceId: source.id,
    in: 0,
    out: source.duration,
    speed: 1,
    volume: 1,
    muted: false,
    mirrored: false,
    rotation: 0,
    zoom: 1,
    panX: 0,
    panY: 0,
    captions: [],
  };
}

/** Appends by default. Does nothing when the source is not in the project or the clip id is taken. */
export function addClip(project: EditorProject, clip: Clip, index?: number): EditorProject {
  if (!findSource(project, clip.sourceId)) return project;
  if (project.clips.some((c) => c.id === clip.id)) return project;
  const last = project.clips.length;
  return { ...project, clips: spliced(project.clips, toIndexWithin(index, last), 0, clip) };
}

/** Also drops the source when this was the last clip using it. */
export function removeClip(project: EditorProject, clipId: string): EditorProject {
  const removed = project.clips.find((c) => c.id === clipId);
  if (!removed) return project;
  const clips = project.clips.filter((c) => c !== removed);
  const sources = clips.some((c) => c.sourceId === removed.sourceId)
    ? project.sources
    : project.sources.filter((s) => s.id !== removed.sourceId);
  return { ...project, sources, clips };
}

/** The edge that moves gives way; the other edge stays where it is. */
export function trimClip(project: EditorProject, clipId: string, patch: TrimPatch): EditorProject {
  return changeClip(project, clipId, (clip, source) => {
    const range = clampRange(
      { start: clip.in, end: clip.out },
      { start: patch.in, end: patch.out },
      source.duration,
    );
    return withChanges(clip, { in: range.start, out: range.end });
  });
}

/**
 * Cuts a clip in two at a source time. Does nothing when a half would be too short.
 * Captions are cut only at the split point, so those hidden by an earlier trim are not lost.
 */
export function splitClip(
  project: EditorProject,
  clipId: string,
  sourceTime: number,
  newId: IdFactory,
): EditorProject {
  const index = project.clips.findIndex((c) => c.id === clipId);
  if (index < 0) return project;
  const clip = project.clips[index];
  const shortest = MIN_CLIP_SECONDS - TIME_TOLERANCE;
  // Written so that NaN fails the check.
  if (!(sourceTime - clip.in >= shortest && clip.out - sourceTime >= shortest)) return project;

  const first: Clip = {
    ...clip,
    out: sourceTime,
    captions: clip.captions
      .filter((c) => c.start < sourceTime - TIME_TOLERANCE)
      .map((c) => withChanges(c, { end: Math.min(c.end, sourceTime) })),
  };
  const second: Clip = {
    ...clip,
    id: newId(),
    in: sourceTime,
    captions: clip.captions
      .filter((c) => c.end > sourceTime + TIME_TOLERANCE)
      .map((c) => ({ ...c, id: newId(), start: Math.max(c.start, sourceTime) })),
  };
  return { ...project, clips: spliced(project.clips, index, 1, first, second) };
}

/** The copy goes right after the original. */
export function duplicateClip(
  project: EditorProject,
  clipId: string,
  newId: IdFactory,
): EditorProject {
  const index = project.clips.findIndex((c) => c.id === clipId);
  if (index < 0) return project;
  const clip = project.clips[index];
  const copy: Clip = {
    ...clip,
    id: newId(),
    captions: clip.captions.map((c) => ({ ...c, id: newId() })),
  };
  return { ...project, clips: spliced(project.clips, index + 1, 0, copy) };
}

/** `toIndex` is the clip's position after the move. */
export function moveClip(project: EditorProject, clipId: string, toIndex: number): EditorProject {
  const from = project.clips.findIndex((c) => c.id === clipId);
  if (from < 0 || Number.isNaN(toIndex)) return project;
  const to = toIndexWithin(toIndex, project.clips.length - 1);
  if (to === from) return project;
  const clips = spliced(spliced(project.clips, from, 1), to, 0, project.clips[from]);
  return { ...project, clips };
}

export function updateClip(
  project: EditorProject,
  clipId: string,
  patch: ClipPatch,
): EditorProject {
  return changeClip(project, clipId, (clip) => {
    const mirrorChanges = patch.mirrored !== undefined && patch.mirrored !== clip.mirrored;
    // Pan is in output space, so it has to flip too, or mirroring would show another part of the picture.
    const panX = patch.panX ?? (mirrorChanges && clip.panX !== 0 ? -clip.panX : undefined);
    return withChanges(clip, {
      speed: clampSetting('speed', patch.speed),
      volume: clampSetting('volume', patch.volume),
      zoom: clampSetting('zoom', patch.zoom),
      panX: clampSetting('panX', panX),
      panY: clampSetting('panY', patch.panY),
      rotation: toRotation(patch.rotation),
      muted: patch.muted,
      mirrored: patch.mirrored,
    });
  });
}

/** Turns the picture a quarter clockwise. */
export function rotateClip(project: EditorProject, clipId: string): EditorProject {
  return changeClip(project, clipId, (clip) =>
    withChanges(clip, { rotation: toRotation(clip.rotation + 90) }),
  );
}

// --- Captions ---

// Captions are limited by the source, not by the trim, so extending a clip brings them back.

export function addCaption(
  project: EditorProject,
  clipId: string,
  caption: Caption,
): EditorProject {
  return changeClip(project, clipId, (clip, source) => {
    if (clip.captions.some((c) => c.id === caption.id)) return clip;
    const added: Caption = {
      ...caption,
      ...clampRange({ start: 0, end: source.duration }, caption, source.duration),
      text: limitCaptionText(caption.text),
    };
    return { ...clip, captions: [...clip.captions, added] };
  });
}

export function updateCaption(
  project: EditorProject,
  clipId: string,
  captionId: string,
  patch: CaptionPatch,
): EditorProject {
  return changeClip(project, clipId, (clip, source) => {
    const index = clip.captions.findIndex((c) => c.id === captionId);
    if (index < 0) return clip;
    const caption = clip.captions[index];
    const updated = withChanges(caption, {
      ...clampRange(caption, patch, source.duration),
      text: patch.text === undefined ? undefined : limitCaptionText(patch.text),
      position: patch.position,
      size: patch.size,
    });
    return updated === caption
      ? clip
      : { ...clip, captions: spliced(clip.captions, index, 1, updated) };
  });
}

export function removeCaption(
  project: EditorProject,
  clipId: string,
  captionId: string,
): EditorProject {
  return changeClip(project, clipId, (clip) => {
    const captions = clip.captions.filter((c) => c.id !== captionId);
    return captions.length === clip.captions.length ? clip : { ...clip, captions };
  });
}

// --- Limits, shared with the draft validation ---

/**
 * Moves the edges named in `patch`, keeping the range inside the source and at least
 * MIN_CLIP_SECONDS long. A source shorter than that only allows its full length.
 * NaN and undefined leave an edge alone.
 */
export function clampRange(
  current: TimeRange,
  patch: Partial<TimeRange>,
  duration: number,
): TimeRange {
  const newStart = movedEdge(current.start, patch.start);
  const newEnd = movedEdge(current.end, patch.end);
  let { start, end } = current;
  if (newStart !== null) {
    const limit = newEnd === null ? end : duration;
    start = clamp(newStart, 0, Math.max(0, limit - MIN_CLIP_SECONDS));
  }
  if (newEnd !== null) {
    end = clamp(newEnd, Math.min(duration, start + MIN_CLIP_SECONDS), duration);
  }
  return { start, end };
}

/** Undefined when there is no usable value. */
export function clampSetting(
  key: keyof typeof CLIP_LIMITS,
  value: number | undefined,
): number | undefined {
  if (value === undefined || Number.isNaN(value)) return undefined;
  const [min, max] = CLIP_LIMITS[key];
  return clamp(value, min, max);
}

export function limitCaptionText(text: string): string {
  // Do not leave half of an emoji at the cut.
  return text.length <= MAX_CAPTION_LENGTH
    ? text
    : text.slice(0, MAX_CAPTION_LENGTH).replace(/[\uD800-\uDBFF]$/, '');
}

// --- Helpers ---

function movedEdge(current: number, wanted: number | undefined): number | null {
  return wanted === undefined || Number.isNaN(wanted) || wanted === current ? null : wanted;
}

function toRotation(degrees: number | undefined): Rotation | undefined {
  if (degrees === undefined || !Number.isFinite(degrees)) return undefined;
  const quarters = Math.round(degrees / 90) % 4;
  return (((quarters + 4) % 4) * 90) as Rotation;
}

function toIndexWithin(index: number | undefined, last: number): number {
  return index === undefined || Number.isNaN(index) ? last : clamp(Math.trunc(index), 0, last);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function findSource(project: EditorProject, sourceId: string): ProjectSource | undefined {
  return project.sources.find((s) => s.id === sourceId);
}

function changeClip(
  project: EditorProject,
  clipId: string,
  change: (clip: Clip, source: ProjectSource) => Clip,
): EditorProject {
  const index = project.clips.findIndex((c) => c.id === clipId);
  if (index < 0) return project;
  const clip = project.clips[index];
  const source = findSource(project, clip.sourceId);
  if (!source) return project;
  const changed = change(clip, source);
  return changed === clip
    ? project
    : { ...project, clips: spliced(project.clips, index, 1, changed) };
}

/** `Array.toSpliced`, which is newer than the app's compile target. */
function spliced<T>(items: readonly T[], index: number, remove: number, ...added: T[]): T[] {
  return [...items.slice(0, index), ...added, ...items.slice(index + remove)];
}

/** Copies `value` with the given changes, or returns it as is when none differ. */
function withChanges<T extends object>(value: T, changes: Partial<T>): T {
  const keys = (Object.keys(changes) as (keyof T)[]).filter(
    (key) => changes[key] !== undefined && changes[key] !== value[key],
  );
  if (keys.length === 0) return value;
  const next = { ...value };
  for (const key of keys) next[key] = changes[key] as T[keyof T];
  return next;
}
