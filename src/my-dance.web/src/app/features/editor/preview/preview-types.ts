import { Signal } from '@angular/core';

import { EditorProject } from '../model/project';

export type PreviewState = 'empty' | 'loading' | 'ready' | 'error';

/** `unauthorized` means the session has expired, `not-found` that the recording is gone. */
export type RefusalReason = 'network' | 'unauthorized' | 'not-found';

/** Why a source cannot be shown. */
export type SourceProblem = RefusalReason | 'unsupported' | 'blocked-autoplay';

/** Where the files of the sources are. */
export interface SourceStreams {
  /** A new URL with a valid access token. Rejects when the session has expired. */
  streamUrl(sourceId: string): Promise<string>;
  /** Finds out why the server refused such a URL. Never rejects. */
  whyRefused(sourceId: string): Promise<RefusalReason>;
}

/** Plays the edit in a canvas. All times are timeline seconds. */
export interface PreviewPlayer {
  readonly time: Signal<number>;
  readonly duration: Signal<number>;
  readonly playing: Signal<boolean>;
  /** True while playback or a seek waits for data. */
  readonly buffering: Signal<boolean>;
  readonly state: Signal<PreviewState>;
  /** Problems by source id. */
  readonly problems: Signal<ReadonlyMap<string, SourceProblem>>;

  /** The canvas is resized by the player to its CSS size and device pixel ratio. */
  attach(canvas: HTMLCanvasElement): void;
  /** Call on every change. Keeps the playhead on the same time, limited to the new duration. */
  setProject(project: EditorProject): void;
  play(): Promise<void>;
  pause(): void;
  /** Safe to call many times per second; only the latest wanted time is shown. */
  seek(time: number): void;
  /**
   * While an edge is dragged: show this moment of a source instead of the playhead, without moving the playhead.
   * Null returns to the playhead.
   */
  showSourceMoment(moment: { clipId: string; sourceTime: number } | null): void;
  retry(sourceId: string): void;
  destroy(): void;
}

export interface ThumbnailOptions {
  readonly signal: AbortSignal;
  /** Lower ones come first; equal ones in the order of asking. */
  readonly rank: number;
  /** Called while waiting, each time a picture arrives that is nearer than those before. */
  readonly onNearer: (picture: ImageBitmap) => void;
}

/** Small pictures for the clips in the timeline. */
export interface ThumbnailProvider {
  /** Goes up when pictures that failed before can be asked for again. */
  readonly version: Signal<number>;
  /**
   * Draws the source picture nearest to `sourceTime` when it is available. Nearby times share a picture.
   * Resolves to null when it cannot be made; never rejects. Requests that are no longer wanted should be aborted.
   */
  get(sourceId: string, sourceTime: number, options: ThumbnailOptions): Promise<ImageBitmap | null>;
  /** The nearest picture of the source that is already there. */
  nearest(sourceId: string, sourceTime: number): ImageBitmap | null;
  destroy(): void;
}
