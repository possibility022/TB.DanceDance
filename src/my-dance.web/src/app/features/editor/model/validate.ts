/** Checks drafts read from IndexedDB, which may be damaged or written by another app version. */

import { TIME_TOLERANCE, TimeRange, clampRange, clampSetting, limitCaptionText } from './edits';
import { Caption, Clip, EditorProject, MIN_CLIP_SECONDS, ProjectSource } from './project';

/** Thrown inside this file only; `parseProject` turns it into null. */
class InvalidProject extends Error {}

type Fields = Readonly<Record<string, unknown>>;

/**
 * Null when the version is unknown, or a field is missing or has the wrong type.
 * Numbers that are only out of range are clamped. Unknown fields are dropped.
 */
export function parseProject(value: unknown): EditorProject | null {
  try {
    return readProject(value);
  } catch (error) {
    if (error instanceof InvalidProject) return null;
    throw error;
  }
}

function readProject(value: unknown): EditorProject {
  const p = fields(value);
  const version = oneOf(p['version'], [1]);
  const sources = list(p['sources'], readSource);
  const output = fields(p['output']);
  return {
    version,
    id: identifier(p['id']),
    name: text(p['name']),
    sources,
    clips: list(p['clips'], (clip) => readClip(clip, sources)),
    output: {
      aspect: oneOf(output['aspect'], ['16:9', '9:16', '1:1', '4:3']),
      quality: oneOf(output['quality'], [720, 1080]),
      fps: oneOf(output['fps'], [30, 60]),
    },
  };
}

function readSource(value: unknown): ProjectSource {
  const s = fields(value);
  return {
    id: identifier(s['id']),
    name: text(s['name']),
    recordedAt: s['recordedAt'] === null ? null : text(s['recordedAt']),
    duration: positive(s['duration']),
    width: positive(s['width']),
    height: positive(s['height']),
    hasAudio: flag(s['hasAudio']),
  };
}

function readClip(value: unknown, sources: readonly ProjectSource[]): Clip {
  const c = fields(value);
  const source = sources.find((s) => s.id === c['sourceId']);
  if (!source) throw new InvalidProject();
  const setting = (key: Parameters<typeof clampSetting>[0]): number => {
    const stored = finite(c[key]);
    return clampSetting(key, stored) ?? stored;
  };
  const shortest = Math.min(MIN_CLIP_SECONDS, source.duration) - TIME_TOLERANCE;
  const range = readRange(c['in'], c['out'], source.duration, shortest);
  return {
    id: identifier(c['id']),
    sourceId: source.id,
    in: range.start,
    out: range.end,
    speed: setting('speed'),
    volume: setting('volume'),
    muted: flag(c['muted']),
    mirrored: flag(c['mirrored']),
    rotation: oneOf(c['rotation'], [0, 90, 180, 270]),
    zoom: setting('zoom'),
    panX: setting('panX'),
    panY: setting('panY'),
    captions: list(c['captions'], (caption) => readCaption(caption, source.duration)),
  };
}

function readCaption(value: unknown, duration: number): Caption {
  const c = fields(value);
  return {
    id: identifier(c['id']),
    text: limitCaptionText(text(c['text'])),
    // Splitting a clip can leave a caption shorter than the minimum for new ones. Keep it as it is.
    ...readRange(c['start'], c['end'], duration, TIME_TOLERANCE),
    position: oneOf(c['position'], ['top', 'middle', 'bottom']),
    size: oneOf(c['size'], ['small', 'medium', 'large']),
  };
}

/** Good ranges are kept to the last bit, so that saving and loading changes nothing. */
function readRange(
  startValue: unknown,
  endValue: unknown,
  duration: number,
  shortest: number,
): TimeRange {
  const range = { start: finite(startValue), end: finite(endValue) };
  const valid = range.start >= 0 && range.end <= duration && range.end - range.start >= shortest;
  return valid ? range : clampRange({ start: 0, end: duration }, range, duration);
}

function fields(value: unknown): Fields {
  if (typeof value !== 'object' || value === null) throw new InvalidProject();
  return value as Fields;
}

/** Reads items that must have different ids. */
function list<T extends { readonly id: string }>(value: unknown, read: (item: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new InvalidProject();
  // Array.from also visits holes, which map() would skip.
  const items = Array.from(value, (item: unknown) => read(item));
  if (new Set(items.map((item) => item.id)).size !== items.length) throw new InvalidProject();
  return items;
}

function oneOf<const T>(value: unknown, allowed: readonly T[]): T {
  const match = allowed.find((item) => item === value);
  if (match === undefined) throw new InvalidProject();
  return match;
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw new InvalidProject();
  return value;
}

function identifier(value: unknown): string {
  const id = text(value);
  if (id === '') throw new InvalidProject();
  return id;
}

function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new InvalidProject();
  return value;
}

function finite(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new InvalidProject();
  return value;
}

function positive(value: unknown): number {
  const number = finite(value);
  if (number <= 0) throw new InvalidProject();
  return number;
}
