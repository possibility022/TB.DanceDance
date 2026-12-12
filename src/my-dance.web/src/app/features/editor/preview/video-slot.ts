import { SourceProblem, SourceStreams } from './preview-types';

export interface VideoSlotEvents {
  /** A picture arrived, or loading went on or stopped. */
  changed(slot: VideoSlot): void;
  failed(slot: VideoSlot, sourceId: string, problem: SourceProblem): void;
  /** The browser paused the video, for example for a phone call. */
  interrupted?(slot: VideoSlot): void;
}

// Codes of HTMLMediaElement.error.
const ABORTED = 1;
const NETWORK_FAILED = 2;

/** An error this soon after a new URL means that the URL was not the cause. */
const RECOVERY_PAUSE_MS = 10_000;

/**
 * A reusable hidden <video>. It is either on its way to `target`, standing there (`settled`), or
 * playing on from there (`running`).
 */
export class VideoSlot {
  sourceId: string | null = null;
  /** Source seconds. NaN once playback has moved on. */
  target = NaN;
  settled = false;
  running = false;
  lastUsed = 0;
  /** Source time of the newest picture, when the browser tells. */
  pictureTime: number | null = null;

  private hasNewPicture = false;
  private soughtTarget = NaN;
  private loads = 0;
  private hasMetadata = false;
  private pictureRequest = 0;
  private recovering = false;
  private recoveredAt = -Infinity;
  private readonly listening = new AbortController();

  constructor(
    readonly element: HTMLVideoElement,
    private readonly streams: SourceStreams,
    private readonly events: VideoSlotEvents,
  ) {
    element.playsInline = true;
    element.muted = true;

    const on = (event: string, listener: () => void) =>
      element.addEventListener(event, listener, { signal: this.listening.signal });
    on('loadedmetadata', () => {
      this.hasMetadata = true;
      this.seek();
    });
    on('seeked', () => this.onSeeked());
    on('error', () => void this.onError());
    on('pause', () => {
      if (this.running && element.paused && !element.ended) this.events.interrupted?.(this);
    });
  }

  get position(): number {
    return this.element.currentTime;
  }

  /** The end of the file, which may come slightly before the end of the clip. */
  get ended(): boolean {
    return this.running && this.element.ended;
  }

  get starved(): boolean {
    return this.running && !this.ended && this.element.readyState < 3;
  }

  /** Stops, and goes to a position. Only the newest target counts while a seek is under way. */
  moveTo(sourceId: string, target: number): void {
    if (this.sourceId === sourceId && this.target === target) return;
    this.stop();
    this.target = target;
    this.settled = false;
    if (this.sourceId === sourceId) {
      this.seek();
    } else {
      this.sourceId = sourceId;
      this.recovering = false;
      this.recoveredAt = -Infinity;
      void this.load();
    }
  }

  /** Only when settled. */
  play(): void {
    this.running = true;
    this.target = NaN;
    this.requestPicture();
    const sourceId = this.sourceId;
    this.element.play().catch((error: unknown) => {
      const isBlocked = error instanceof DOMException && error.name === 'NotAllowedError';
      if (isBlocked && this.running && sourceId !== null && sourceId === this.sourceId) {
        this.stop();
        this.events.failed(this, sourceId, 'blocked-autoplay');
      }
    });
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.element.pause();
    // A reload after an error goes back here.
    this.target = this.element.currentTime;
  }

  /** Phones let a video play only after a play() inside a tap. Later ones are then allowed too. */
  unlock(): void {
    this.element.play().catch(() => undefined);
    this.element.pause();
  }

  /** True once for each new picture. */
  takePicture(): boolean {
    const isNew = this.hasNewPicture || (this.running && !this.reportsPictures);
    this.hasNewPicture = false;
    return isNew;
  }

  release(): void {
    this.stop();
    this.unload();
    this.sourceId = null;
    this.target = NaN;
  }

  destroy(): void {
    this.listening.abort();
    this.release();
    this.element.remove();
  }

  private get reportsPictures(): boolean {
    return 'requestVideoFrameCallback' in this.element;
  }

  private unload(): void {
    this.loads++;
    this.hasMetadata = false;
    this.settled = false;
    this.hasNewPicture = false;
    if (this.reportsPictures) this.element.cancelVideoFrameCallback(this.pictureRequest);
    this.element.removeAttribute('src');
    // Without this the browser keeps the connection and the decoder.
    this.element.load();
  }

  private async load(): Promise<void> {
    this.unload();
    const load = this.loads;
    try {
      const url = await this.streams.streamUrl(this.sourceId!);
      if (load === this.loads) this.element.src = url;
    } catch {
      if (load === this.loads) this.fail(navigator.onLine === false ? 'network' : 'unauthorized');
    }
  }

  private seek(): void {
    // Setting currentTime to NaN throws.
    if (!this.hasMetadata || this.element.seeking || !Number.isFinite(this.target)) return;
    this.soughtTarget = this.target;
    this.requestPicture();
    this.element.currentTime = Math.min(this.target, this.element.duration);
  }

  private onSeeked(): void {
    if (!this.hasMetadata || this.element.seeking || this.settled) return;
    this.hasNewPicture = true;
    if (this.soughtTarget === this.target) {
      this.settled = true;
      if (this.recovering) this.recoveredAt = performance.now();
      this.recovering = false;
    } else {
      this.seek();
    }
    this.events.changed(this);
  }

  private requestPicture(): void {
    this.pictureTime = null;
    if (!this.reportsPictures) return;
    this.element.cancelVideoFrameCallback(this.pictureRequest);
    const next = () => {
      this.pictureRequest = this.element.requestVideoFrameCallback((_now, { mediaTime }) => {
        this.pictureTime = mediaTime;
        this.hasNewPicture = true;
        // Until the seek is done this may still be a picture from before it.
        if (this.running || !this.settled) next();
        // Some browsers have the right one only after `seeked`.
        else this.events.changed(this);
      });
    };
    next();
  }

  /** The access token in the URL expires, so the first error is answered with a new URL. */
  private async onError(): Promise<void> {
    const code = this.element.error?.code;
    if (!code || code === ABORTED || this.sourceId === null) return;
    const url = this.element.src;
    if (this.running) this.target = this.element.currentTime;
    this.stop();
    this.settled = false;

    if (!this.recovering && performance.now() - this.recoveredAt > RECOVERY_PAUSE_MS) {
      this.recovering = true;
      this.events.changed(this);
      return this.load();
    }
    const load = this.loads;
    const problem = await this.diagnose(url, code);
    if (load === this.loads) this.fail(problem);
  }

  /** A <video> does not tell why loading failed, so the server is asked again. */
  private async diagnose(url: string, code: number): Promise<SourceProblem> {
    const sourceId = this.sourceId!;
    try {
      const response = await fetch(url, { headers: { Range: 'bytes=0-0' } });
      void response.body?.cancel();
      if (response.status === 401) return await this.streams.whyRefused(sourceId);
      if (response.status === 404) return 'not-found';
      return response.ok && code !== NETWORK_FAILED ? 'unsupported' : 'network';
    } catch {
      return 'network';
    }
  }

  private fail(problem: SourceProblem): void {
    const sourceId = this.sourceId!;
    this.release();
    this.events.failed(this, sourceId, problem);
  }
}
