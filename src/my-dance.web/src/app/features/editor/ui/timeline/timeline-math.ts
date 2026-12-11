import { TimelineEntry } from '../../model/timeline';

/** Pixels per second. One frame of 30 fps is then 20 px wide, enough to point at. */
export const MAX_SCALE = 600;

/** Room on both sides of the clips, so that the outer handles can be reached. */
export const GUTTER = 28;

const RULER_STEPS = [0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
const MIN_LABEL_DISTANCE = 76;

/** Seconds between two labels on the ruler, so that they do not touch. */
export function rulerStep(scale: number): number {
  return RULER_STEPS.find((step) => step * scale >= MIN_LABEL_DISTANCE) ?? 7200;
}

/** The scale at which everything fits. */
export function fitScale(duration: number, viewportWidth: number): number {
  const room = Math.max(1, viewportWidth - 2 * GUTTER);
  return duration > 0 ? Math.min(MAX_SCALE, room / duration) : MAX_SCALE;
}

/** The zoom slider runs from 0 (fit) to 1 (frames). Each step multiplies, as the eye expects. */
export function scaleToLevel(scale: number, fit: number): number {
  if (fit >= MAX_SCALE) return 0;
  return Math.min(1, Math.max(0, Math.log(scale / fit) / Math.log(MAX_SCALE / fit)));
}

export function levelToScale(level: number, fit: number): number {
  return fit * Math.pow(MAX_SCALE / fit, level);
}

/** Where a dragged clip would land when the pointer is at `time`, as its index after the move. */
export function dropIndex(
  entries: readonly TimelineEntry[],
  draggedIndex: number,
  time: number,
): number {
  return entries.filter(
    (entry) => entry.index !== draggedIndex && (entry.start + entry.end) / 2 < time,
  ).length;
}

/** The time of the gap that `dropIndex` stands for. Null when the clip would stay. */
export function dropMarker(
  entries: readonly TimelineEntry[],
  draggedIndex: number,
  index: number,
): number | null {
  if (index === draggedIndex) return null;
  const others = entries.filter((entry) => entry.index !== draggedIndex);
  return others.at(index)?.start ?? others.at(-1)?.end ?? null;
}

export interface Tile {
  /** Counts pieces of the source, so a tile keeps its picture while the clip is trimmed. */
  readonly key: number;
  /** Pixels from the clip's left edge. */
  readonly left: number;
  readonly sourceTime: number;
}

/** The thumbnails needed for the part of a clip between `from` and `to`, in pixels. */
export function visibleTiles(
  clip: { readonly in: number; readonly out: number; readonly speed: number },
  scale: number,
  tileWidth: number,
  from: number,
  to: number,
): Tile[] {
  const width = ((clip.out - clip.in) / clip.speed) * scale;
  const start = Math.max(0, from);
  const end = Math.min(width, to);
  if (end <= start) return [];
  const secondsPerTile = (tileWidth / scale) * clip.speed;
  const offset = (clip.in / clip.speed) * scale;
  const tiles: Tile[] = [];
  const last = Math.ceil((offset + end) / tileWidth);
  for (let key = Math.floor((offset + start) / tileWidth); key < last; key++) {
    tiles.push({
      key,
      left: key * tileWidth - offset,
      sourceTime: Math.min(clip.out, Math.max(clip.in, (key + 0.5) * secondsPerTile)),
    });
  }
  return tiles;
}

/** Which thumbnails of a clip are loaded first: the first one, the middle, the quarters, the rest. */
export function loadingRank(index: number, count: number): number {
  if (index === 0) return 0;
  if (index === Math.floor(count / 2)) return 1;
  if (index === Math.floor(count / 4) || index === Math.floor((count * 3) / 4)) return 2;
  return 3;
}
