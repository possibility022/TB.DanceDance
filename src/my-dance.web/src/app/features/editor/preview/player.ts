import { computed, signal } from '@angular/core';

import { Clip, EditorProject } from '../model/project';
import {
  clipTimeToTimeline,
  layout,
  locate,
  outputSize,
  projectDuration,
  TimelineEntry,
} from '../model/timeline';
import { drawFrame } from '../render/compositor';
import { PreviewPlayer, PreviewState, SourceProblem, SourceStreams } from './preview-types';
import { continues, isPastClip, pickSlot, seekTarget, upcomingJumps } from './schedule';
import { VideoSlot, VideoSlotEvents } from './video-slot';

/** The playing one, and two that wait at the next cuts. */
const SLOTS = 3;
/** After an edit during playback, a smaller difference than this is not worth a seek. */
const PLAYING_TOLERANCE = 0.15;
/** Most seeks are faster than this, and a flashing spinner is worse than none. */
const BUFFERING_DELAY_MS = 150;
const MAX_PIXEL_RATIO = 2;

/** For the thumbnails, which share the network and the decoder. */
export interface PlayerObserver {
  busy(busy: boolean): void;
  retried(sourceId: string): void;
}

interface Shot {
  readonly clip: Clip;
  readonly sourceTime: number;
  /** Null for a source moment, which is not a place on the timeline. */
  readonly entry: TimelineEntry | null;
}

/**
 * Plays with <video> elements, so the browser takes care of sound, sync and pitch. Everything that
 * changes what must be on screen ends in `place()`; everything that brings it closer in `refresh()`.
 */
export class VideoPreviewPlayer implements PreviewPlayer {
  readonly time = signal(0);
  readonly duration = signal(0);
  readonly playing = signal(false);
  readonly buffering = signal(false);
  readonly problems = signal<ReadonlyMap<string, SourceProblem>>(new Map());
  readonly state = computed<PreviewState>(() => {
    const sourceId = this.shownSource();
    if (sourceId === null) return 'empty';
    if (this.isBroken(sourceId)) return 'error';
    return this.hasPicture() ? 'ready' : 'loading';
  });

  private readonly shownSource = signal<string | null>(null);
  private readonly hasPicture = signal(false);

  private project: EditorProject | null = null;
  private entries: TimelineEntry[] = [];
  private moment: { clipId: string; sourceTime: number } | null = null;

  private readonly slots: VideoSlot[];
  private active: VideoSlot | null = null;
  private shot: Shot | null = null;
  private uses = 0;
  private needsDrawing = false;

  private canvas: HTMLCanvasElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private tickRequest = 0;
  private bufferingTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly listening = new AbortController();

  constructor(
    streams: SourceStreams,
    createVideo: () => HTMLVideoElement,
    private readonly observer: PlayerObserver | null = null,
  ) {
    const events: VideoSlotEvents = {
      changed: (slot) => {
        if (slot === this.active) this.refresh();
      },
      failed: (slot, sourceId, problem) => this.fail(slot, sourceId, problem),
      interrupted: () => this.pause(),
    };
    this.slots = Array.from({ length: SLOTS }, () => {
      const video = createVideo();
      video.preload = 'auto';
      return new VideoSlot(video, streams, events);
    });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) this.pause();
      },
      { signal: this.listening.signal },
    );
  }

  attach(canvas: HTMLCanvasElement): void {
    this.resizeObserver?.disconnect();
    this.canvas = canvas;
    this.resizeObserver = new ResizeObserver(() => {
      if (this.resize()) this.redraw();
    });
    this.resizeObserver.observe(canvas);
    this.resize();
    this.redraw();
  }

  setProject(project: EditorProject): void {
    if (this.listening.signal.aborted) return;
    this.project = project;
    this.entries = layout(project);
    this.duration.set(projectDuration(project));
    this.time.update((time) => Math.min(time, this.duration()));

    const sources = new Set(project.sources.map((source) => source.id));
    this.setProblems((problems) => {
      for (const id of problems.keys()) if (!sources.has(id)) problems.delete(id);
    });
    for (const slot of this.slots) {
      if (slot.sourceId !== null && !sources.has(slot.sourceId)) slot.release();
    }
    this.place(true);
  }

  async play(): Promise<void> {
    if (this.playing() || this.entries.length === 0) return;
    for (const slot of this.slots) slot.unlock();
    this.setProblems((problems) => {
      for (const [id, problem] of problems) if (problem === 'blocked-autoplay') problems.delete(id);
    });
    this.moment = null;
    if (this.time() >= this.duration() - 1e-6) this.time.set(0);
    this.playing.set(true);
    this.tickRequest = requestAnimationFrame(this.tick);
    this.place();
  }

  pause(): void {
    if (!this.playing()) return;
    this.halt();
    this.place();
  }

  seek(time: number): void {
    if (Number.isNaN(time)) return;
    this.time.set(Math.max(0, Math.min(time, this.duration())));
    if (this.moment === null) this.place();
  }

  showSourceMoment(moment: { clipId: string; sourceTime: number } | null): void {
    if (moment === null && this.moment === null) return;
    this.halt();
    this.moment = moment;
    this.place();
  }

  retry(sourceId: string): void {
    this.setProblems((problems) => problems.delete(sourceId));
    this.observer?.retried(sourceId);
    this.place(true);
  }

  destroy(): void {
    this.halt();
    this.listening.abort();
    this.resizeObserver?.disconnect();
    clearTimeout(this.bufferingTimer);
    this.project = null;
    this.entries = [];
    this.canvas = null;
    this.active = null;
    this.shot = null;
    for (const slot of this.slots) slot.destroy();
  }

  private halt(): void {
    this.playing.set(false);
    cancelAnimationFrame(this.tickRequest);
    this.active?.stop();
  }

  private readonly tick = (): void => {
    this.tickRequest = requestAnimationFrame(this.tick);
    const { active, shot } = this;
    if (active?.running && shot?.entry) {
      // The picture can be a little ahead of the clock.
      const reached = Math.max(active.position, active.pictureTime ?? 0);
      if (active.ended || isPastClip(shot.clip, reached))
        return this.goOn(shot.entry, active.position);
      this.time.set(clipTimeToTimeline(shot.entry, active.position));
    }
    this.refresh();
  };

  private goOn(entry: TimelineEntry, sourceTime: number): void {
    const next = this.entries.at(entry.index + 1);
    if (!next) {
      this.halt();
      this.time.set(this.duration());
      this.place();
    } else if (continues(entry.clip, next.clip) && !this.active?.ended) {
      this.time.set(clipTimeToTimeline(next, sourceTime));
      this.place(true);
    } else {
      this.time.set(next.start);
      this.place();
    }
  }

  private findShot(): Shot | null {
    if (!this.project) return null;
    const { moment } = this;
    const clip = moment && this.entries.find((entry) => entry.clip.id === moment.clipId)?.clip;
    if (clip) return { clip, sourceTime: moment.sourceTime, entry: null };
    const position = locate(this.project, this.time());
    return position && { ...position, clip: position.entry.clip };
  }

  /** Puts a video at what must be on screen. `mayRunOn` leaves a playing one that is close enough. */
  private place(mayRunOn = false): void {
    const previous = this.active;
    const shot = (this.shot = this.findShot());
    this.shownSource.set(shot?.clip.sourceId ?? null);
    this.needsDrawing = true;

    if (!shot || this.isBroken(shot.clip.sourceId)) {
      this.halt();
      this.active = null;
      if (!shot) this.hasPicture.set(false);
      this.draw();
      this.setWaiting(false);
      return;
    }

    const { clip, sourceTime } = shot;
    const runsOn =
      mayRunOn &&
      previous?.running &&
      previous.sourceId === clip.sourceId &&
      Math.abs(previous.position - sourceTime) < PLAYING_TOLERANCE;
    if (!runsOn) {
      const target = seekTarget(clip, sourceTime);
      this.active = pickSlot(this.slots, clip.sourceId, target, previous)!;
      if (this.active !== previous) previous?.stop();
      this.active.moveTo(clip.sourceId, target);
    }
    this.active!.lastUsed = ++this.uses;
    this.applySettings();
    this.refresh();
  }

  private refresh(): void {
    const { active, shot } = this;
    if (!active || !shot) return;
    const hasNewPicture = active.takePicture();
    if (hasNewPicture || (this.needsDrawing && active.settled)) this.draw();
    if (active.settled) {
      if (this.playing() && !active.running) {
        this.applySettings();
        active.play();
      }
      if (shot.entry) this.prepareNext(shot.entry);
    }
    this.setWaiting(!active.settled || active.starved);
  }

  private prepareNext(entry: TimelineEntry): void {
    let free = this.slots.filter((slot) => slot !== this.active);
    for (const clip of upcomingJumps(this.entries, entry.index, this.time())) {
      if (this.problems().has(clip.sourceId)) continue;
      const target = seekTarget(clip, clip.in);
      const slot = pickSlot(free, clip.sourceId, target);
      slot?.moveTo(clip.sourceId, target);
      free = free.filter((other) => other !== slot);
    }
  }

  private applySettings(): void {
    const { active, shot } = this;
    if (!active || !shot) return;
    const { element } = active;
    const { clip } = shot;
    element.volume = clip.volume;
    element.muted = clip.muted;
    element.preservesPitch = true;
    if (element.playbackRate !== clip.speed) element.playbackRate = clip.speed;
  }

  private draw(): void {
    const ctx = this.canvas?.getContext('2d', { alpha: false });
    if (!ctx || !this.canvas) return;
    const { active, shot } = this;
    this.needsDrawing = false;
    if (!shot || !this.project) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }
    // In the coordinates of the export, so that rounding the canvas size changes nothing.
    const output = outputSize(this.project.output);
    ctx.setTransform(
      this.canvas.width / output.width,
      0,
      0,
      this.canvas.height / output.height,
      0,
      0,
    );
    drawFrame(ctx, {
      output,
      image: active?.element ?? null,
      sourceWidth: active?.element.videoWidth ?? 0,
      sourceHeight: active?.element.videoHeight ?? 0,
      clip: shot.clip,
      sourceTime: active?.running ? active.position : shot.sourceTime,
    });
    ctx.resetTransform();
    if (active) this.hasPicture.set(true);
  }

  private redraw(): void {
    this.needsDrawing = true;
    if (this.active) this.refresh();
    else this.draw();
  }

  /** True when the size changed. */
  private resize(): boolean {
    const { canvas } = this;
    if (!canvas) return false;
    const ratio = Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (width === 0 || height === 0 || (width === canvas.width && height === canvas.height))
      return false;

    // Resizing clears the canvas. The old picture fills in when the video is not ready.
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext('2d')?.drawImage(canvas, 0, 0);
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d', { alpha: false })?.drawImage(copy, 0, 0, width, height);
    return true;
  }

  private fail(slot: VideoSlot, sourceId: string, problem: SourceProblem): void {
    this.setProblems((problems) => problems.set(sourceId, problem));
    if (slot === this.active || sourceId === this.shot?.clip.sourceId) {
      this.halt();
      this.place();
    }
  }

  /** Autoplay problems stop the sound, not the picture. */
  private isBroken(sourceId: string): boolean {
    const problem = this.problems().get(sourceId);
    return problem !== undefined && problem !== 'blocked-autoplay';
  }

  private setProblems(change: (problems: Map<string, SourceProblem>) => void): void {
    const problems = new Map(this.problems());
    change(problems);
    this.problems.set(problems);
  }

  private setWaiting(waiting: boolean): void {
    this.observer?.busy(waiting || this.playing());
    if (!waiting) {
      clearTimeout(this.bufferingTimer);
      this.bufferingTimer = undefined;
      this.buffering.set(false);
    } else if (this.bufferingTimer === undefined) {
      this.bufferingTimer = setTimeout(() => this.buffering.set(true), BUFFERING_DELAY_MS);
    }
  }
}
