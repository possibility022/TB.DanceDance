import { signal } from '@angular/core';

import { SourceStreams, ThumbnailOptions, ThumbnailProvider } from './preview-types';
import { pickSlot } from './schedule';
import { VideoSlot } from './video-slot';

const MAX_VIDEOS = 2;
const MAX_CACHED = 300;
const STEP_SECONDS = 0.5;
const HEIGHT = 72;
/** Idle videos hold a connection, and browsers allow few of them to one server. */
const RELEASE_AFTER_MS = 5000;

interface Moment {
  readonly sourceId: string;
  readonly time: number;
}

interface Picture extends Moment {
  readonly image: ImageBitmap;
}

interface Request extends Moment {
  readonly key: string;
  readonly options: ThumbnailOptions;
  readonly resolve: (picture: ImageBitmap | null) => void;
  /** Seconds between the wanted picture and the best one so far. */
  distance: number;
}

/** Takes pictures from hidden videos, one seek at a time for each. */
export class VideoThumbnails implements ThumbnailProvider {
  private readonly retries = signal(0);
  readonly version = this.retries.asReadonly();
  /** Least recently used first. Dropped pictures are not closed, as the page may still show them. */
  private readonly cache = new Map<string, Picture>();
  /** In the order in which they are wanted. */
  private requests: Request[] = [];
  private readonly slots: VideoSlot[];
  private readonly jobs = new Map<VideoSlot, Request>();
  private readonly failedSources = new Set<string>();
  private uses = 0;
  private paused = false;
  private destroyed = false;
  private releaseTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(streams: SourceStreams, createVideo: () => HTMLVideoElement) {
    this.slots = Array.from({ length: MAX_VIDEOS }, () => {
      const video = createVideo();
      video.preload = 'metadata';
      return new VideoSlot(video, streams, {
        changed: (slot) => void this.takePicture(slot),
        failed: (slot, sourceId) => {
          this.failedSources.add(sourceId);
          this.jobs.delete(slot);
          this.finish((request) => request.sourceId === sourceId, null);
        },
      });
    });
  }

  get(
    sourceId: string,
    sourceTime: number,
    options: ThumbnailOptions,
  ): Promise<ImageBitmap | null> {
    const { signal, rank } = options;
    const step = Math.max(0, Math.round(sourceTime / STEP_SECONDS));
    const key = `${step} ${sourceId}`;
    const cached = this.cache.get(key);
    if (cached) {
      this.remember(key, cached);
      return Promise.resolve(cached.image);
    }
    if (this.destroyed || signal.aborted || this.failedSources.has(sourceId)) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      const time = step * STEP_SECONDS;
      const distance = this.findNearest(sourceId, time)?.distance ?? Infinity;
      const request = { key, sourceId, time, options, resolve, distance };
      signal.addEventListener('abort', () => this.finish((other) => other === request, null), {
        once: true,
      });
      const behind = this.requests.findIndex((other) => other.options.rank > rank);
      this.requests.splice(behind < 0 ? this.requests.length : behind, 0, request);
      this.work();
    });
  }

  nearest(sourceId: string, sourceTime: number): ImageBitmap | null {
    return this.findNearest(sourceId, sourceTime)?.image ?? null;
  }

  /** While paused no new seeks start, so that playback gets the network and the decoder. */
  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.paused = paused;
    this.work();
  }

  retry(sourceId: string): void {
    if (this.failedSources.delete(sourceId)) this.retries.update((count) => count + 1);
  }

  destroy(): void {
    this.destroyed = true;
    clearTimeout(this.releaseTimer);
    for (const slot of this.slots) slot.destroy();
    this.finish(() => true, null);
    this.cache.clear();
  }

  private work(): void {
    if (this.destroyed) return;
    clearTimeout(this.releaseTimer);
    if (this.requests.length === 0 && this.jobs.size === 0) {
      this.releaseTimer = setTimeout(() => {
        for (const slot of this.slots) slot.release();
      }, RELEASE_AFTER_MS);
    }
    if (this.paused) return;

    for (const request of this.requests) {
      if (this.jobs.size === MAX_VIDEOS) return;
      const isBusy = [...this.jobs.values()].some((job) => job.sourceId === request.sourceId);
      if (isBusy) continue;
      const free = this.slots.filter((slot) => !this.jobs.has(slot));
      const slot = pickSlot(free, request.sourceId, request.time)!;
      this.jobs.set(slot, request);
      slot.lastUsed = ++this.uses;
      slot.moveTo(request.sourceId, request.time);
      if (slot.settled) void this.takePicture(slot);
    }
  }

  private async takePicture(slot: VideoSlot): Promise<void> {
    const job = this.jobs.get(slot);
    if (!job || !slot.settled) return;
    const image = await shrink(slot.element).catch(() => null);
    // The browser may report the same picture twice.
    if (this.jobs.get(slot) !== job) return;
    this.jobs.delete(slot);
    if (image) {
      const { sourceId, time } = job;
      this.remember(job.key, { sourceId, time, image });
      this.offer({ sourceId, time, image });
    }
    this.finish((request) => request.key === job.key, image);
  }

  private offer({ sourceId, time, image }: Picture): void {
    for (const request of this.requests) {
      const distance = Math.abs(request.time - time);
      if (request.sourceId !== sourceId || distance === 0 || distance >= request.distance) continue;
      request.distance = distance;
      request.options.onNearer(image);
    }
  }

  private findNearest(sourceId: string, time: number) {
    let best: { image: ImageBitmap; distance: number } | null = null;
    for (const picture of this.cache.values()) {
      const distance = Math.abs(picture.time - time);
      if (picture.sourceId === sourceId && distance < (best?.distance ?? Infinity)) {
        best = { image: picture.image, distance };
      }
    }
    return best;
  }

  private finish(matches: (request: Request) => boolean, picture: ImageBitmap | null): void {
    const done = this.requests.filter(matches);
    this.requests = this.requests.filter((request) => !done.includes(request));
    for (const request of done) request.resolve(picture);
    this.work();
  }

  private remember(key: string, picture: Picture): void {
    this.cache.delete(key);
    this.cache.set(key, picture);
    if (this.cache.size > MAX_CACHED) this.cache.delete(this.cache.keys().next().value!);
  }
}

/** By way of a canvas, because not every browser can shrink a video in createImageBitmap. */
function shrink(video: HTMLVideoElement): Promise<ImageBitmap> {
  const height = Math.round(HEIGHT * Math.min(2, window.devicePixelRatio || 1));
  const canvas = document.createElement('canvas');
  canvas.height = height;
  canvas.width = Math.max(1, Math.round((height * video.videoWidth) / video.videoHeight));
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('No 2D canvas'));
  ctx.imageSmoothingQuality = 'medium';
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return createImageBitmap(canvas);
}
