import { signal } from '@angular/core';

import { EditorProject } from '../../model/project';
import { projectDuration } from '../../model/timeline';
import {
  PreviewPlayer,
  PreviewState,
  SourceProblem,
  ThumbnailOptions,
  ThumbnailProvider,
} from '../../preview/preview-types';

type Moment = { clipId: string; sourceTime: number } | null;

/** Remembers what it was told, without showing anything. */
export class FakePlayer implements PreviewPlayer {
  readonly time = signal(0);
  readonly duration = signal(0);
  readonly playing = signal(false);
  readonly buffering = signal(false);
  readonly state = signal<PreviewState>('empty');
  readonly problems = signal<ReadonlyMap<string, SourceProblem>>(new Map());

  project: EditorProject | null = null;
  moment: Moment = null;
  readonly retried: string[] = [];
  destroyed = false;

  attach(): void {
    // Nothing to draw.
  }
  setProject(project: EditorProject): void {
    this.project = project;
    this.duration.set(projectDuration(project));
    this.state.set(project.clips.length > 0 ? 'ready' : 'empty');
    this.seek(this.time());
  }
  async play(): Promise<void> {
    this.playing.set(true);
  }
  pause(): void {
    this.playing.set(false);
  }
  seek(time: number): void {
    this.time.set(Math.min(this.duration(), Math.max(0, time)));
  }
  showSourceMoment(moment: Moment): void {
    this.moment = moment;
  }
  retry(sourceId: string): void {
    this.retried.push(sourceId);
  }
  destroy(): void {
    this.destroyed = true;
  }
}

export class FakeThumbnails implements ThumbnailProvider {
  readonly version = signal(0);
  readonly requests: { sourceId: string; time: number; options: ThumbnailOptions }[] = [];
  /** Given as a stand-in for every picture. */
  standIn: ImageBitmap | null = null;

  async get(
    sourceId: string,
    time: number,
    options: ThumbnailOptions,
  ): Promise<ImageBitmap | null> {
    this.requests.push({ sourceId, time, options });
    return null;
  }
  nearest(): ImageBitmap | null {
    return this.standIn;
  }
  destroy(): void {
    // Nothing to free.
  }
}

export function createFakePreview(): { player: FakePlayer; thumbnails: FakeThumbnails } {
  return { player: new FakePlayer(), thumbnails: new FakeThumbnails() };
}
