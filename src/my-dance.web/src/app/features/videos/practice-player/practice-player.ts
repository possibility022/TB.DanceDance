import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';

import { FocusKind } from '../../../shared/keyboard/focus-kind';
import {
  DEFAULT_FRAME_SECONDS,
  FrameReport,
  frameSecondsBetween,
  frameStep,
} from '../../../shared/playback/frame-length';
import {
  NORMAL_PLAYBACK_RATE,
  clampRate,
  rateLabel,
  stepRate,
} from '../../../shared/playback/playback-rate';
import { formatTime } from '../../../shared/playback/time-text';
import { Icon } from '../../../shared/ui/icon/icon';
import { ToolButton } from '../../../shared/ui/tool-button/tool-button';
import {
  PLAYER_SHORTCUTS,
  PlayerCommands,
  SHORTCUT_LIST,
  handlePlayerShortcut,
} from './player-shortcuts';
import { SpeedControl } from './speed-control';

/** Most waits, as after every seek, are shorter than this, and a flashing spinner is worse than none. */
const BUFFERING_DELAY_MS = 300;
/** Page Up and Page Down on the position slider. */
const LONG_STEP_SECONDS = 10;

/** iOS Safari can only show the <video> itself in full screen. */
type AppleVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/**
 * A player for learning steps: its own controls in place of the browser's, a speed between
 * quarter and double, steps of one frame or one second, and keyboard shortcuts.
 */
@Component({
  selector: 'app-practice-player',
  imports: [Icon, SpeedControl, ToolButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './practice-player.html',
  styleUrl: './practice-player.scss',
  host: {
    '(document:keydown)': 'onKeydown($event)',
    '(document:fullscreenchange)': 'onFullscreenChange()',
  },
})
export class PracticePlayer implements PlayerCommands {
  readonly src = input.required<string>();
  readonly poster = input<string | null>(null);
  /** The name of the video for screen readers. */
  readonly label = input('');

  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly videoRef = viewChild.required<ElementRef<HTMLVideoElement>>('video');

  readonly shortcuts = PLAYER_SHORTCUTS;
  readonly shortcutList = SHORTCUT_LIST;
  readonly formatTime = formatTime;

  readonly time = signal(0);
  readonly duration = signal(0);
  readonly playing = signal(false);
  readonly buffering = signal(false);
  readonly failed = signal(false);
  readonly muted = signal(false);
  /** Stays when the next recording is opened, which is how people practise a whole routine. */
  readonly rate = signal(NORMAL_PLAYBACK_RATE);
  readonly fullscreen = signal(false);
  readonly canFullscreen = signal(false);
  readonly frameSeconds = signal(DEFAULT_FRAME_SECONDS);
  /** Said by screen readers after a shortcut changed something that cannot be seen from the focus. */
  readonly announcement = signal('');

  readonly ready = computed(() => this.duration() > 0);
  readonly positionText = computed(
    () => `${formatTime(this.time())} of ${formatTime(this.duration())}`,
  );

  private frameRequest: number | null = null;
  private lastFrame: FrameReport | null = null;
  private bufferingTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // A new recording: what was known about the old one is no longer true.
    effect(() => {
      this.src();
      untracked(() => this.reset());
    });
    afterNextRender(() => {
      const video = this.video;
      // Dancers want to hear the music at its own pitch when it is slowed down.
      video.preservesPitch = true;
      this.canFullscreen.set(
        !!this.doc.fullscreenEnabled ||
          typeof (video as AppleVideo).webkitEnterFullscreen === 'function',
      );
    });
    inject(DestroyRef).onDestroy(() => {
      this.stopWatchingFrames();
      clearTimeout(this.bufferingTimer);
    });
  }

  private get video(): HTMLVideoElement {
    return this.videoRef().nativeElement;
  }

  // --- Commands ---

  togglePlay(): void {
    const video = this.video;
    if (video.paused || video.ended) void this.play();
    else video.pause();
  }

  seekTo(time: number): void {
    if (!this.ready() || !Number.isFinite(time)) return;
    const target = Math.min(this.duration(), Math.max(0, time));
    this.video.currentTime = target;
    this.time.set(target);
  }

  /** Stops first, so the picture stays on the frame that was asked for. */
  stepFrames(frames: number): void {
    if (!this.ready()) return;
    this.video.pause();
    this.seekTo(frameStep(this.video.currentTime, frames, this.frameSeconds(), this.duration()));
  }

  stepSeconds(seconds: number): void {
    this.seekTo(this.video.currentTime + seconds);
  }

  toStart(): void {
    this.seekTo(0);
  }

  toEnd(): void {
    this.seekTo(this.duration());
  }

  setRate(rate: number): void {
    const next = clampRate(rate);
    if (next === null) return;
    this.rate.set(next);
    this.applyRate();
  }

  slower(): void {
    this.setRate(stepRate(this.rate(), -1));
    this.announce(`Speed ${rateLabel(this.rate())}`);
  }

  faster(): void {
    this.setRate(stepRate(this.rate(), 1));
    this.announce(`Speed ${rateLabel(this.rate())}`);
  }

  normalSpeed(): void {
    this.setRate(NORMAL_PLAYBACK_RATE);
    this.announce('Normal speed');
  }

  toggleMute(): void {
    this.video.muted = !this.video.muted;
    this.muted.set(this.video.muted);
  }

  toggleFullscreen(): void {
    const doc = this.doc;
    if (doc.fullscreenElement) {
      void doc.exitFullscreen().catch(() => undefined);
      return;
    }
    const root = this.host.nativeElement;
    if (doc.fullscreenEnabled && root.requestFullscreen) {
      void root.requestFullscreen().catch(() => undefined);
      return;
    }
    (this.video as AppleVideo).webkitEnterFullscreen?.();
  }

  // --- Keys ---

  onKeydown(event: KeyboardEvent): void {
    if (handlePlayerShortcut(event, this)) event.preventDefault();
  }

  /** The position slider: the arrows step like everywhere on the page, Page Up and Down further. */
  onSliderKeydown(event: KeyboardEvent): void {
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      this.stepSeconds(event.key === 'PageUp' ? LONG_STEP_SECONDS : -LONG_STEP_SECONDS);
      event.preventDefault();
      return;
    }
    const asIfUnfocused: FocusKind = 'other';
    if (handlePlayerShortcut(event, this, asIfUnfocused)) event.preventDefault();
  }

  // --- Video events ---

  onMetadata(): void {
    const duration = this.video.duration;
    this.duration.set(Number.isFinite(duration) && duration > 0 ? duration : 0);
    this.applyRate();
  }

  onTimeUpdate(): void {
    this.time.set(this.video.currentTime);
  }

  onPlay(): void {
    this.playing.set(true);
    this.failed.set(false);
    this.watchFrames();
  }

  onPause(): void {
    this.playing.set(false);
    this.time.set(this.video.currentTime);
    this.stopWatchingFrames();
  }

  onEnded(): void {
    this.onPause();
  }

  onWaiting(): void {
    clearTimeout(this.bufferingTimer);
    this.bufferingTimer = setTimeout(() => this.buffering.set(true), BUFFERING_DELAY_MS);
  }

  onCanPlay(): void {
    clearTimeout(this.bufferingTimer);
    this.buffering.set(false);
  }

  onError(): void {
    this.failed.set(true);
    this.onCanPlay();
  }

  /** Changes made outside the player's own controls, as in the iPhone's full screen player. */
  onRateChange(): void {
    const rate = clampRate(this.video.playbackRate);
    if (rate !== null && rate !== this.rate()) this.rate.set(rate);
  }

  onVolumeChange(): void {
    this.muted.set(this.video.muted);
  }

  onFullscreenChange(): void {
    this.fullscreen.set(this.doc.fullscreenElement === this.host.nativeElement);
  }

  retry(): void {
    this.failed.set(false);
    this.video.load();
  }

  // --- Inside ---

  private async play(): Promise<void> {
    try {
      await this.video.play();
    } catch {
      // Refused (autoplay rules) or interrupted by a pause: the video stays paused, as shown.
    }
  }

  private applyRate(): void {
    const video = this.video;
    // A new source starts at defaultPlaybackRate.
    video.defaultPlaybackRate = this.rate();
    video.playbackRate = this.rate();
  }

  private reset(): void {
    this.stopWatchingFrames();
    this.time.set(0);
    this.duration.set(0);
    this.playing.set(false);
    this.failed.set(false);
    this.frameSeconds.set(DEFAULT_FRAME_SECONDS);
    this.lastFrame = null;
  }

  /** The time of every shown frame: a smooth clock, and the length of a frame for the steps. */
  private watchFrames(): void {
    const video = this.video;
    if (this.frameRequest !== null || typeof video.requestVideoFrameCallback !== 'function') return;
    const next = () => {
      this.frameRequest = video.requestVideoFrameCallback((_now, frame) => {
        this.frameRequest = null;
        this.onFrame(frame);
        if (!video.paused) next();
      });
    };
    next();
  }

  private stopWatchingFrames(): void {
    if (this.frameRequest !== null)
      this.videoRef()?.nativeElement.cancelVideoFrameCallback(this.frameRequest);
    this.frameRequest = null;
  }

  private onFrame(frame: FrameReport): void {
    // Faster than normal, the screen can skip frames without counting them as dropped.
    if (this.lastFrame && this.video.playbackRate <= 1) {
      const seconds = frameSecondsBetween(this.lastFrame, frame);
      if (seconds !== null) this.frameSeconds.set(seconds);
    }
    this.lastFrame = frame;
    this.time.set(frame.mediaTime);
  }

  private announce(text: string): void {
    this.announcement.set(text);
  }
}
