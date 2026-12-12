import { Clip, EditorProject } from '../model/project';

/** Helpers for the specs in this folder. */

let clips = 0;

export function testClip(sourceId: string, start: number, end: number, more: Partial<Clip> = {}) {
  const clip: Clip = {
    id: `clip-${clips++}`,
    sourceId,
    in: start,
    out: end,
    speed: 1,
    volume: 1,
    muted: false,
    mirrored: false,
    rotation: 0,
    zoom: 1,
    panX: 0,
    panY: 0,
    captions: [],
    ...more,
  };
  return clip;
}

export function testProject(clips: readonly Clip[]): EditorProject {
  const ids = [...new Set(clips.map((clip) => clip.sourceId))];
  return {
    version: 1,
    id: 'project',
    name: 'Project',
    sources: ids.map((id) => ({
      id,
      name: id,
      recordedAt: null,
      duration: 100,
      width: 1280,
      height: 720,
      hasAudio: true,
    })),
    clips,
    output: { aspect: '16:9', quality: 720, fps: 30 },
  };
}

/** A <video> that only moves when the test says so. */
export class FakeVideo extends EventTarget {
  muted = false;
  volume = 1;
  playbackRate = 1;
  preservesPitch = false;
  playsInline = false;
  preload = '';
  duration = 100;
  videoWidth = 1280;
  videoHeight = 720;
  readyState = 0;
  seeking = false;
  paused = true;
  ended = false;
  error: { code: number } | null = null;
  /** Every position that was sought. */
  readonly seeks: number[] = [];
  playError: DOMException | null = null;
  private source = '';
  private time = 0;

  get src(): string {
    return this.source;
  }

  set src(url: string) {
    this.source = url;
  }

  get currentTime(): number {
    return this.time;
  }

  set currentTime(time: number) {
    this.time = time;
    this.seeks.push(time);
    this.seeking = true;
  }

  play(): Promise<void> {
    if (this.playError) return Promise.reject(this.playError);
    this.paused = false;
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  load(): void {
    this.readyState = 0;
    this.seeking = false;
    this.error = null;
    this.time = 0;
  }

  remove(): void {
    // It is in no page.
  }

  removeAttribute(name: string): void {
    if (name === 'src') this.source = '';
  }

  /** The server answers: finishes loading or the seek under way. */
  respond(): void {
    if (this.source && this.readyState === 0) {
      this.readyState = 4;
      this.dispatchEvent(new Event('loadedmetadata'));
    }
    if (this.seeking) {
      this.seeking = false;
      this.dispatchEvent(new Event('seeked'));
    }
  }

  fail(code: number): void {
    this.error = { code };
    this.dispatchEvent(new Event('error'));
  }

  /** Playback goes on by so many seconds on the clock. */
  advance(seconds: number): void {
    if (!this.paused) this.time += seconds * this.playbackRate;
  }
}

/** Lets pending promises finish. */
export const settle = () => new Promise<void>((resolve) => setTimeout(resolve));
