import { SourceStreams, ThumbnailProvider } from './preview-types';
import { pickSlot } from './schedule';
import { VideoSlot } from './video-slot';

const MAX_VIDEOS = 2;
const MAX_CACHED = 300;
const STEP_SECONDS = 0.5;
const HEIGHT = 72;
/** Idle videos hold a connection, and browsers allow few of them to one server. */
const RELEASE_AFTER_MS = 5000;

interface Request {
  readonly key: string;
  readonly sourceId: string;
  readonly time: number;
  readonly resolve: (picture: ImageBitmap | null) => void;
}

/** Takes pictures from hidden videos, one seek at a time for each, newest request first. */
export class VideoThumbnails implements ThumbnailProvider {
  /** Least recently used first. Dropped pictures are not closed, as the page may still show them. */
  private readonly cache = new Map<string, ImageBitmap>();
  /** Newest last. */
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

  get(sourceId: string, sourceTime: number, signal: AbortSignal): Promise<ImageBitmap | null> {
    const step = Math.max(0, Math.round(sourceTime / STEP_SECONDS));
    const key = `${step} ${sourceId}`;
    const cached = this.cache.get(key);
    if (cached) {
      this.remember(key, cached);
      return Promise.resolve(cached);
    }
    if (this.destroyed || signal.aborted || this.failedSources.has(sourceId)) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      const request = { key, sourceId, time: step * STEP_SECONDS, resolve };
      signal.addEventListener('abort', () => this.finish((other) => other === request, null), {
        once: true,
      });
      this.requests.push(request);
      this.work();
    });
  }

  /** While paused no new seeks start, so that playback gets the network and the decoder. */
  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.paused = paused;
    this.work();
  }

  retry(sourceId: string): void {
    this.failedSources.delete(sourceId);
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

    for (const request of [...this.requests].reverse()) {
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
    const picture = await shrink(slot.element).catch(() => null);
    // The browser may report the same picture twice.
    if (this.jobs.get(slot) !== job) return;
    this.jobs.delete(slot);
    if (picture) this.remember(job.key, picture);
    this.finish((request) => request.key === job.key, picture);
  }

  private finish(matches: (request: Request) => boolean, picture: ImageBitmap | null): void {
    const done = this.requests.filter(matches);
    this.requests = this.requests.filter((request) => !done.includes(request));
    for (const request of done) request.resolve(picture);
    this.work();
  }

  private remember(key: string, picture: ImageBitmap): void {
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
