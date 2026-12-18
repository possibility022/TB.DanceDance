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
import {
  LoopMedia,
  LoopRange,
  LoopRunner,
  LoopWait,
  clampPause,
  fitLoop,
  fullRange,
  MIN_LOOP_SECONDS,
  moveLoop,
  loopFrom,
  QUICK_LOOP_SECONDS,
  setLoopEnd,
  setLoopStart,
} from '../../../shared/playback/practice-loop';
import { formatExactTime, formatTime } from '../../../shared/playback/time-text';
import { LoopStore, SavedSettings } from '../../../shared/playback/loop-store';
import { Icon } from '../../../shared/ui/icon/icon';
import { ToolButton } from '../../../shared/ui/tool-button/tool-button';
import {
  PLAYER_SHORTCUTS,
  PlayerCommands,
  SHORTCUT_LIST,
  handlePlayerShortcut,
} from './player-shortcuts';
import { LoopPanel } from './loop-panel';
import { SpeedControl } from './speed-control';

/** Most waits, as after every seek, are shorter than this, and a flashing spinner is worse than none. */
const BUFFERING_DELAY_MS = 300;
/** Page Up and Page Down on the position slider. */
const LONG_STEP_SECONDS = 10;

let nextId = 0;

/** An arrow on a handle of the loop moves it this far, with Shift this far. */
const HANDLE_STEP_SECONDS = 0.1;
const HANDLE_LONG_STEP_SECONDS = 1;

type LoopDrag =
  | { readonly part: 'start' | 'end'; readonly pointerId: number }
  | {
      readonly part: 'move';
      readonly pointerId: number;
      readonly from: LoopRange;
      readonly grabbedAt: number;
    };

/** iOS Safari can only show the <video> itself in full screen. */
type AppleVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/**
 * A player for learning steps: its own controls in place of the browser's, a speed between
 * quarter and double, steps of one frame or one second, a part that repeats with time to get
 * ready in between, and keyboard shortcuts.
 */
@Component({
  selector: 'app-practice-player',
  imports: [Icon, LoopPanel, SpeedControl, ToolButton],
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
  /** What the settings are remembered under, for example the id of the video. Null: not remembered. */
  readonly videoId = input<string | null>(null);

  private readonly store = inject(LoopStore);
  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly stripRef = viewChild<ElementRef<HTMLElement>>('strip');
  private readonly videoRef = viewChild.required<ElementRef<HTMLVideoElement>>('video');

  readonly shortcuts = PLAYER_SHORTCUTS;
  readonly shortcutList = SHORTCUT_LIST;
  readonly handleParts = ['start', 'end'] as const;
  readonly formatTime = formatTime;

  readonly time = signal(0);
  readonly duration = signal(0);
  readonly playing = signal(false);
  readonly buffering = signal(false);
  readonly failed = signal(false);
  readonly muted = signal(false);
  /** Normal for each recording; the speed chosen in the options is remembered per recording. */
  readonly rate = signal(NORMAL_PLAYBACK_RATE);
  readonly fullscreen = signal(false);
  readonly canFullscreen = signal(false);
  readonly frameSeconds = signal(DEFAULT_FRAME_SECONDS);
  /** Said by screen readers after a shortcut changed something that cannot be seen from the focus. */
  readonly announcement = signal('');

  /** The advanced controls: loop, speed and the shortcuts for them. Hidden until asked for. */
  readonly optionsOpen = signal(false);
  readonly optionsId = `practice-options-${nextId++}`;

  readonly loopEnabled = signal(false);
  /** The whole recording until a part is chosen. */
  readonly loopRange = signal<LoopRange>({ start: 0, end: 0 });
  /** Seconds between repeats. */
  readonly loopPause = signal(0);
  readonly loopWait = signal<LoopWait>({ waiting: false, secondsLeft: 0 });
  /** During the pause between repeats the video stands, but the loop goes on. */
  readonly shownPlaying = computed(() => this.playing() || this.loopWait().waiting);
  /** Where the loop is on the position slider, in percent. */
  readonly loopMark = computed(() => {
    const duration = this.duration();
    if (!this.loopEnabled() || duration <= 0) return null;
    const { start, end } = this.loopRange();
    return { left: (start / duration) * 100, width: ((end - start) / duration) * 100 };
  });

  readonly ready = computed(() => this.duration() > 0);
  readonly positionText = computed(
    () => `${formatTime(this.time())} of ${formatTime(this.duration())}`,
  );

  private readonly loop = new LoopRunner(
    lazyMedia(() => this.video),
    (wait) => this.onLoopWait(wait),
  );
  private drag: LoopDrag | null = null;
  /** The range changed during the drag: a plain click on a handle changes nothing. */
  private dragMoved = false;
  /** The saved settings apply when the options open the first time for a recording, not again. */
  private savedApplied = false;
  /** A part was chosen or remembered; otherwise the loop is the whole recording and saves no range. */
  private rangeChosen = false;
  /** The person chose the sound before the options opened: that wins over the saved one. */
  private soundChosen = false;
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
      this.loop.dispose();
      this.stopWatchingFrames();
      clearTimeout(this.bufferingTimer);
    });
  }

  private get video(): HTMLVideoElement {
    return this.videoRef().nativeElement;
  }

  // --- Commands ---

  toggleOptions(): void {
    this.optionsOpen.update((open) => !open);
    if (this.optionsOpen()) this.loadSaved();
    else this.drag = null;
    this.announce(this.optionsOpen() ? 'Options open' : 'Options closed');
  }

  togglePlay(): void {
    // Pause during the pause between repeats: the loop stops.
    if (this.loop.waiting) {
      this.loop.cancelWait();
      return;
    }
    const video = this.video;
    if (video.paused || video.ended) void this.play();
    else video.pause();
  }

  seekTo(time: number): void {
    if (!this.ready() || !Number.isFinite(time)) return;
    this.loop.cancelWait();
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
    this.persist();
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
    this.soundChosen = true;
    this.persist();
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

  // --- Loop ---

  setLoopEnabled(enabled: boolean): void {
    if (enabled && !this.ready()) return;
    this.loopEnabled.set(enabled);
    this.syncLoop();
    this.persist();
  }

  toggleLoop(): void {
    if (!this.ready()) return;
    this.setLoopEnabled(!this.loopEnabled());
    this.announce(this.loopEnabled() ? `Loop on. ${this.loopText()}` : 'Loop off');
  }

  setLoopStartAt(time: number): void {
    if (!this.ready()) return;
    this.loop.cancelWait();
    this.loopRange.set(setLoopStart(this.loopRange(), time, this.duration()));
    this.rangeChosen = true;
    this.setLoopEnabled(true);
  }

  setLoopEndAt(time: number): void {
    if (!this.ready()) return;
    this.loop.cancelWait();
    this.loopRange.set(setLoopEnd(this.loopRange(), time, this.duration()));
    this.rangeChosen = true;
    this.setLoopEnabled(true);
  }

  setLoopPause(seconds: number): void {
    this.loopPause.set(clampPause(seconds));
    this.syncLoop();
    this.persist();
  }

  /** Plays the next repeat now instead of at the end of the countdown. */
  skipWait(): void {
    this.loop.skipWait();
  }

  /** A quick loop around the playhead: the next few seconds. */
  loopNext(): void {
    if (!this.ready()) return;
    this.loop.cancelWait();
    this.rangeChosen = true;
    this.loopRange.set(loopFrom(this.video.currentTime, QUICK_LOOP_SECONDS, this.duration()));
    this.setLoopEnabled(true);
    this.announce(`Loop on. ${this.loopText()}`);
  }

  markLoopStart(): void {
    if (!this.ready()) return;
    this.setLoopStartAt(this.video.currentTime);
    this.announce(`Loop on. ${this.loopText()}`);
  }

  markLoopEnd(): void {
    if (!this.ready()) return;
    this.setLoopEndAt(this.video.currentTime);
    this.announce(`Loop on. ${this.loopText()}`);
  }

  // --- The part on the position slider ---

  /** The time, in seconds, under a pointer over the strip. */
  private timeAt(clientX: number): number {
    const rect = this.stripRef()?.nativeElement.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const fraction = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return fraction * this.duration();
  }

  /** Puts one edge at `time` without letting it cross the other, and shows that frame. */
  private dragEdge(part: 'start' | 'end', time: number): boolean {
    const range = this.loopRange();
    const duration = this.duration();
    const next =
      part === 'start'
        ? setLoopStart(range, Math.min(time, range.end - MIN_LOOP_SECONDS), duration)
        : setLoopEnd(range, Math.max(time, range.start + MIN_LOOP_SECONDS), duration);
    return this.changeRange(next, part === 'end' ? next.end : next.start);
  }

  /** Only a part that is different is acted on: playback stops, the frame shows, the wait ends. */
  private changeRange(next: LoopRange, frameAt: number): boolean {
    const range = this.loopRange();
    if (next.start === range.start && next.end === range.end) return false;
    this.loopRange.set(next);
    this.rangeChosen = true;
    this.syncLoop();
    this.showFrameAt(frameAt);
    return true;
  }

  /** Stops first, like the frame steps: playing on from the end of the loop would bounce back. */
  private showFrameAt(time: number): void {
    this.video.pause();
    this.seekTo(time);
  }

  onHandleDown(event: PointerEvent, part: 'start' | 'end' | 'move'): void {
    if (!this.optionsOpen() || !this.ready() || (event.button ?? 0) !== 0) return;
    try {
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    } catch {
      // The pointer is gone already; the drag then ends with its own events.
    }
    this.dragMoved = false;
    this.drag =
      part === 'move'
        ? {
            part,
            pointerId: event.pointerId,
            from: this.loopRange(),
            grabbedAt: this.timeAt(event.clientX),
          }
        : { part, pointerId: event.pointerId };
    // The strip is not a link or a text: nothing to select or scroll while dragging.
    event.preventDefault();
    if (part !== 'move') (event.currentTarget as HTMLElement).focus?.();
  }

  onHandleMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    // A mouse button let go outside the window never sends its pointerup.
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      this.onHandleUp(event);
      return;
    }
    const time = this.timeAt(event.clientX);
    if (drag.part === 'move') {
      const next = moveLoop(drag.from, time - drag.grabbedAt, this.duration());
      this.dragMoved = this.changeRange(next, next.start) || this.dragMoved;
    } else {
      this.dragMoved = this.dragEdge(drag.part, time) || this.dragMoved;
    }
  }

  onHandleUp(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    this.drag = null;
    if (!this.dragMoved) return;
    this.persist();
    this.announce(`Loop on. ${this.loopText()}`);
  }

  /** How far an edge can go: the start up to the end, the end from the start, less the shortest part. */
  handleBounds(part: 'start' | 'end'): { min: number; max: number } {
    const { start, end } = this.loopRange();
    return part === 'start'
      ? { min: 0, max: Math.max(0, end - MIN_LOOP_SECONDS) }
      : { min: Math.min(this.duration(), start + MIN_LOOP_SECONDS), max: this.duration() };
  }

  /**
   * Like a slider: the arrows move an edge by a tenth of a second, with Shift by a second, Page
   * Up and Down by ten, Home and End to the nearest and the farthest it can go.
   */
  onHandleKeydown(event: KeyboardEvent, part: 'start' | 'end'): void {
    // Alt+Arrow is the browser's Back, Ctrl and Cmd are its own: not for the handle.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? HANDLE_LONG_STEP_SECONDS : HANDLE_STEP_SECONDS;
    const bounds = this.handleBounds(part);
    const range = this.loopRange();
    const edge = part === 'start' ? range.start : range.end;
    let target: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        target = edge + step;
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        target = edge - step;
        break;
      case 'PageUp':
        target = edge + LONG_STEP_SECONDS;
        break;
      case 'PageDown':
        target = edge - LONG_STEP_SECONDS;
        break;
      case 'Home':
        target = bounds.min;
        break;
      case 'End':
        target = bounds.max;
        break;
      default:
        return;
    }
    event.preventDefault();
    if (!this.ready()) return;
    if (this.dragEdge(part, target)) this.persist();
  }

  handleText(part: 'start' | 'end'): string {
    const range = this.loopRange();
    return `${part === 'start' ? 'Loop start' : 'Loop end'} ${formatExactTime(part === 'start' ? range.start : range.end)}`;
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
    const length = Number.isFinite(duration) && duration > 0 ? duration : 0;
    this.duration.set(length);
    // retry() reloads and reports a duration that is not there yet: what was set stays.
    if (length === 0) return;
    const range = this.loopRange();
    this.loopRange.set(range.end > range.start ? fitLoop(range, length) : fullRange(length));
    this.syncLoop();
    this.applyRate();
    this.video.muted = this.muted();
  }

  onTimeUpdate(): void {
    const time = this.video.currentTime;
    this.time.set(time);
    this.loop.check(time);
  }

  onPlay(): void {
    // Played from somewhere else, as the iPhone's full screen player: the person goes on now.
    this.loop.cancelWait();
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
    this.loop.ended();
  }

  onSeeking(): void {
    if (this.loop.isForeignSeek(this.video.currentTime)) this.loop.cancelWait();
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
    // A recording opens at normal speed with the sound on, with only its loop remembered.
    this.optionsOpen.set(false);
    this.savedApplied = false;
    this.soundChosen = false;
    this.rate.set(NORMAL_PLAYBACK_RATE);
    this.muted.set(false);
    const id = this.videoId();
    const saved = id ? this.store.get(id) : null;
    this.loopEnabled.set(saved?.enabled ?? false);
    this.rangeChosen = !!saved?.range;
    this.loopRange.set(saved?.range ?? { start: 0, end: 0 });
    this.loopPause.set(saved?.pauseSeconds ?? 0);
    this.syncLoop();
  }

  /**
   * The options open for the first time: everything remembered about this recording applies, speed
   * and sound too. After that what the person set stays, whatever the storage says.
   */
  private loadSaved(): void {
    if (this.savedApplied) return;
    this.savedApplied = true;
    const id = this.videoId();
    const saved = id ? this.store.get(id) : null;
    if (!saved) return;
    if (saved.range) {
      this.rangeChosen = true;
      this.loopRange.set(this.ready() ? fitLoop(saved.range, this.duration()) : saved.range);
    }
    this.loopEnabled.set(saved.enabled);
    this.loopPause.set(saved.pauseSeconds);
    this.rate.set(saved.rate);
    if (!this.soundChosen) this.muted.set(saved.muted);
    this.syncLoop();
    if (this.ready()) {
      this.applyRate();
      this.video.muted = this.muted();
    }
  }

  /**
   * The loop and the pause are saved wherever they are changed. The speed and the sound only
   * from the options: closed, what is stored for them stays.
   */
  private persist(): void {
    const id = this.videoId();
    if (!id) return;
    // What the store has now, not what it had: another tab may have changed or dropped it.
    const stored = this.store.get(id);
    const range = this.loopRange();
    const inOptions = this.optionsOpen();
    const settings: SavedSettings = {
      range: this.rangeChosen && range.end > range.start ? range : null,
      enabled: this.loopEnabled(),
      pauseSeconds: this.loopPause(),
      rate: inOptions ? this.rate() : (stored?.rate ?? NORMAL_PLAYBACK_RATE),
      muted: inOptions ? this.muted() : (stored?.muted ?? false),
    };
    if (stored && settingsText(settings) === settingsText(stored)) return;
    // Nothing worth a record: a recording that was never touched.
    if (
      !stored &&
      !settings.range &&
      !settings.enabled &&
      settings.pauseSeconds === 0 &&
      !inOptions
    )
      return;
    this.store.save(id, settings);
  }

  private syncLoop(): void {
    this.loop.configure({
      enabled: this.loopEnabled(),
      range: this.loopRange(),
      pauseSeconds: this.loopPause(),
    });
  }

  private onLoopWait(wait: LoopWait): void {
    const started = wait.waiting && !this.loopWait().waiting;
    this.loopWait.set(wait);
    if (started) this.announce(`Pause. Next repeat in ${wait.secondsLeft} seconds`);
  }

  private loopText(): string {
    const { start, end } = this.loopRange();
    return `From ${formatExactTime(start)} to ${formatExactTime(end)}`;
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
    this.loop.check(frame.mediaTime);
  }

  private announce(text: string): void {
    this.announcement.set(text);
  }
}

function settingsText(settings: SavedSettings): string {
  return JSON.stringify(settings);
}

/** The loop gets the <video> once it is there. */
function lazyMedia(video: () => HTMLVideoElement): LoopMedia {
  return {
    get currentTime() {
      return video().currentTime;
    },
    set currentTime(time: number) {
      video().currentTime = time;
    },
    get paused() {
      return video().paused;
    },
    get seeking() {
      return video().seeking;
    },
    play: () => video().play(),
    pause: () => video().pause(),
  };
}
