import { Injectable } from '@angular/core';

import { clampRate } from './playback-rate';
import { LoopRange, clampPause, isLongEnough } from './practice-loop';

const STORAGE_KEY = 'practicePlayer.settings.v1';
/** The recordings remembered; the least recently changed ones go first. */
export const MAX_REMEMBERED_VIDEOS = 50;

/** What the player remembers about one recording. */
export interface SavedSettings {
  /** The chosen part; null when none was chosen. */
  readonly range: LoopRange | null;
  readonly enabled: boolean;
  /** Seconds between repeats. */
  readonly pauseSeconds: number;
  /** Playback speed. */
  readonly rate: number;
  readonly muted: boolean;
}

interface Entry {
  start: number | null;
  end: number | null;
  enabled: boolean;
  pause: number;
  rate: number;
  muted: boolean;
  at: number;
}

/**
 * The practice settings of each recording in this browser. Nothing here throws: without storage
 * (private mode, quota, damaged data) the player simply remembers nothing.
 */
@Injectable({ providedIn: 'root' })
export class LoopStore {
  get(videoId: string): SavedSettings | null {
    const all = this.read();
    return Object.hasOwn(all, videoId) ? toSaved(all[videoId]) : null;
  }

  save(videoId: string, settings: SavedSettings): void {
    const all = this.read();
    all[videoId] = {
      start: settings.range?.start ?? null,
      end: settings.range?.end ?? null,
      enabled: settings.enabled,
      pause: clampPause(settings.pauseSeconds),
      rate: clampRate(settings.rate) ?? 1,
      muted: settings.muted,
      at: Date.now(),
    };
    const newest = Object.entries(all)
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, MAX_REMEMBERED_VIDEOS);
    this.write(Object.fromEntries(newest));
  }

  forget(videoId: string): void {
    const all = this.read();
    if (!Object.hasOwn(all, videoId)) return;
    delete all[videoId];
    this.write(all);
  }

  private read(): Record<string, Entry> {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
        return emptyEntries();
      const valid = emptyEntries();
      for (const [id, entry] of Object.entries(parsed)) {
        if (isEntry(entry)) valid[id] = entry;
      }
      return valid;
    } catch {
      return emptyEntries();
    }
  }

  private write(all: Record<string, Entry>): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch {
      // Not stored: the player works as before, it just is not there next time.
    }
  }
}

/** No prototype: a recording called `__proto__` or `constructor` is an ordinary key. */
function emptyEntries(): Record<string, Entry> {
  return Object.create(null);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isEntry(value: unknown): value is Entry {
  if (typeof value !== 'object' || value === null) return false;
  const e = value as Record<string, unknown>;
  const noRange = e['start'] === null && e['end'] === null;
  const range =
    isFiniteNumber(e['start']) &&
    isFiniteNumber(e['end']) &&
    e['start'] >= 0 &&
    isLongEnough(e['start'], e['end']);
  return (
    (noRange || range) &&
    typeof e['enabled'] === 'boolean' &&
    isFiniteNumber(e['pause']) &&
    isFiniteNumber(e['rate']) &&
    typeof e['muted'] === 'boolean' &&
    isFiniteNumber(e['at'])
  );
}

function toSaved(entry: Entry): SavedSettings {
  return {
    range:
      entry.start !== null && entry.end !== null ? { start: entry.start, end: entry.end } : null,
    enabled: entry.enabled,
    pauseSeconds: clampPause(entry.pause),
    rate: clampRate(entry.rate) ?? 1,
    muted: entry.muted,
  };
}
