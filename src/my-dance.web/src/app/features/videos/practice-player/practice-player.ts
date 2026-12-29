import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';

import { FocusKind, focusKind } from '../../../shared/keyboard/focus-kind';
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
  defaultLoop,
  fitLoop,
  fullRange,
  dragLoopEdge,
  setLoopEnd,
  setLoopStart,
} from '../../../shared/playback/practice-loop';
import { formatExactTime, formatTime } from '../../../shared/playback/time-text';
import { LoopStore, SavedSettings } from '../../../shared/playback/loop-store';
import { ToolButton } from '../../../shared/ui/tool-button/tool-button';
import { PLAYER_SHORTCUTS, PlayerCommands, handlePlayerShortcut } from './player-shortcuts';
import { LoopPanel } from './loop-panel';
import { DESKTOP_QUERY, ShortcutsPopover } from './shortcuts-popover';
import { SpeedControl } from './speed-control';
import { StageCentre, StageInput } from './stage-input';
import { RangeChange, Timeline } from './timeline';
import { Transport } from './transport';
import { anyModalOpen } from '../../../shared/ui/modal/modal';

/** Most waits, as after every seek, are shorter than this, and a flashing spinner is worse than none. */
const BUFFERING_DELAY_MS = 300;
/** Page Up and Page Down on the position slider. */
const LONG_STEP_SECONDS = 10;

let nextId = 0;

/** iOS Safari can only show the <video> itself in full screen. */
type AppleVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/**
 * A player for learning steps: its own controls over the picture, a speed between
 * quarter and double, steps of one frame or one second, a part that repeats with time to get
 * ready in between, and keyboard shortcuts.
 */
@Component({
  selector: 'app-practice-player',
  imports: [LoopPanel, ShortcutsPopover, SpeedControl, Timeline, ToolButton, Transport],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './practice-player.html',
  styleUrls: ['./practice-player.scss', './practice-player.controls.scss'],
  host: {
    '[class.has-options]': 'optionsOpen()',
    '[class.is-idle]': 'stageInput.controls.hidden()',
    '(document:keydown)': 'onKeydown($event)',
    '(document:keyup)': 'stageInput.onKeyUp($event)',
    '(document:fullscreenchange)': 'onFullscreenChange()',
  },
})
export class PracticePlayer implements PlayerCommands {
  readonly src = input.required<string>();
  readonly poster = input<string | null>(null);
  /** The name of the video for screen readers. */
  readonly label = input('');
  /** The name as it is read over the picture in full screen, where the page around it is gone. */
  readonly heading = input('');
  /** What the settings are remembered under, for example the id of the video. Null: not remembered. */
  readonly videoId = input<string | null>(null);

  private readonly store = inject(LoopStore);
  private readonly injector = inject(Injector);
  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly videoRef = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  private readonly stageRef = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly layerRef = viewChild.required<ElementRef<HTMLElement>>('layer');
  private readonly popover = viewChild.required(ShortcutsPopover);
  private readonly footRef = viewChild.required<ElementRef<HTMLElement>>('foot');

  readonly shortcuts = PLAYER_SHORTCUTS;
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
  /** Played at all: until then the controls stay over the first picture. */
  private readonly started = signal(false);
  /** Its metadata is there. Not the same as `ready`: the length of some recordings is never known. */
  private readonly arrived = signal(false);
  /** The browser loads nothing before Play is pressed, as an iPhone that saves data. */
  private readonly waitsForPlay = signal(false);
  readonly stageInput = new StageInput(
    {
      stage: () => this.stageRef().nativeElement,
      layer: () => this.layerRef().nativeElement,
      foot: () => this.footRef().nativeElement,
    },
    {
      held: () => !this.arrived() || !this.started() || this.failed() || this.shortcutsOpen(),
      playing: () => this.shownPlaying(),
      fullscreen: () => this.fullscreen(),
      footStays: () => this.optionsOpen(),
      centre: () => this.centre(),
    },
  );
  readonly frameSeconds = signal(DEFAULT_FRAME_SECONDS);
  /** Said by screen readers after a shortcut changed something that cannot be seen from the focus. */
  readonly announcement = signal('');

  /** The advanced controls: loop, speed and the shortcuts for them. Hidden until asked for. */
  readonly optionsOpen = signal(false);
  readonly optionsId = `practice-options-${nextId++}`;
  /** Said whenever the options open or close, for a page that makes room for them. */
  readonly optionsOpenChange = output<boolean>();
  /** The list of keys in a popover, for desktop screens. */
  readonly shortcutsOpen = signal(false);

  readonly loopEnabled = signal(false);
  /** A part was chosen or remembered; otherwise the loop is the whole recording and saves no range. */
  readonly rangeChosen = signal(false);
  /** The whole recording until a part is chosen. */
  readonly loopRange = signal<LoopRange>({ start: 0, end: 0 });
  /** Seconds between repeats. */
  readonly loopPause = signal(0);
  readonly loopWait = signal<LoopWait>({ waiting: false, secondsLeft: 0 });
  /** The loop starts again: for a moment the video stands, until its `play` event. */
  private readonly restarting = signal(false);
  /** In the pause between repeats, and where a repeat begins, the video stands but the loop goes on. */
  readonly shownPlaying = computed(
    () => this.playing() || this.loopWait().waiting || this.restarting(),
  );
  /** The countdown and the message of a failure take the place of the buttons in the middle. */
  readonly centre = computed<StageCentre>(() =>
    this.failed() ? 'failed' : this.loopWait().waiting ? 'countdown' : 'transport',
  );
  /** Up to where the recording is loaded from the playhead, in seconds. */
  readonly bufferedEnd = signal(0);

  readonly startLabel = computed(() =>
    this.loopEnabled() && this.rangeChosen() ? 'Back to start of loop' : 'Back to start',
  );

  /** The recording is on its way, and nothing of it is there yet. */
  readonly loading = computed(() => !this.arrived() && !this.waitsForPlay() && !this.failed());

  readonly ready = computed(() => this.duration() > 0);
  readonly positionText = computed(
    () => `${formatTime(this.time())} of ${formatTime(this.duration())}`,
  );

  private readonly loop = new LoopRunner(
    lazyMedia(
      () => this.video,
      () => this.playAgain(),
    ),
    (wait) => this.onLoopWait(wait),
  );
  /** The saved settings apply when the options open the first time for a recording, not again. */
  private savedApplied = false;
  /** The thumb is being dragged: the clock follows it, not the video. */
  private scrubbing = false;
  private resumeAfterScrub = false;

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
    this.setOptionsOpen(!this.optionsOpen());
  }

  private setOptionsOpen(open: boolean): void {
    if (open === this.optionsOpen()) return;
    const panel = this.host.nativeElement.querySelector<HTMLElement>(`#${this.optionsId}`);
    // Closing with the focus inside would lose it: it goes back to the button that opened it.
    const hadFocus = !!panel?.contains(this.doc.activeElement);
    this.optionsOpen.set(open);
    this.optionsOpenChange.emit(open);
    if (open) {
      this.loadSaved();
      this.ensurePart();
      // The panel is shown after this render: the focus moves into it, so the keyboard follows.
      afterNextRender(
        () => {
          panel?.focus();
          // On a desktop the card under the picture comes into view. On a phone the focus sees to
          // that, and the picture with its timeline must not be left half way off the screen.
          const target = this.isDesktop() ? panel : this.stageRef().nativeElement;
          target?.scrollIntoView?.({ block: 'nearest' });
        },
        { injector: this.injector },
      );
    } else if (hadFocus) {
      this.host.nativeElement
        .querySelector<HTMLElement>(`button[aria-controls="${this.optionsId}"]`)
        ?.focus();
    }
    this.announce(open ? 'Options open' : 'Options closed');
  }

  private isDesktop(): boolean {
    return this.doc.defaultView?.matchMedia?.(DESKTOP_QUERY).matches === true;
  }

  togglePlay(): void {
    // There is nothing to play: the same as Try again.
    if (this.failed()) {
      this.retry();
      return;
    }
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

  /** To where the loop starts when there is a part, otherwise to the start of the recording. */
  toLoopStart(): void {
    this.seekTo(this.loopEnabled() && this.rangeChosen() ? this.loopRange().start : 0);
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
    // No part chosen: 5 s before the position to 10 s after it.
    if (enabled && !this.rangeChosen()) {
      this.loopRange.set(defaultLoop(this.time(), this.duration()));
      this.rangeChosen.set(true);
    }
    this.loopEnabled.set(enabled);
    this.syncLoop();
    this.persist();
  }

  toggleLoop(): void {
    if (!this.ready()) return;
    // A part that is chosen always repeats: the key takes one, or lets it go.
    if (this.rangeChosen()) {
      this.clearLoop();
      return;
    }
    this.setLoopEnabled(true);
    this.announce(`Loop on. ${this.loopText()}`);
  }

  setLoopStartAt(time: number): void {
    if (!this.ready()) return;
    this.loop.cancelWait();
    this.loopRange.set(setLoopStart(this.loopRange(), time, this.duration()));
    this.rangeChosen.set(true);
    this.setLoopEnabled(true);
  }

  setLoopEndAt(time: number): void {
    if (!this.ready()) return;
    this.loop.cancelWait();
    this.loopRange.set(setLoopEnd(this.loopRange(), time, this.duration()));
    this.rangeChosen.set(true);
    this.setLoopEnabled(true);
  }

  setLoopPause(seconds: number): void {
    this.loopPause.set(clampPause(seconds));
    this.syncLoop();
    this.persist();
    this.announce(
      this.loopPause() === 0
        ? 'No pause between repeats'
        : `Pause ${this.loopPause()} s between repeats`,
    );
  }

  /** Plays the next repeat now instead of at the end of the countdown. */
  skipWait(): void {
    this.loop.skipWait();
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

  /** The thumb is taken: playback waits, so it does not fight the hand or the loop. */
  onScrubStart(): void {
    this.resumeAfterScrub = !this.video.paused;
    this.scrubbing = true;
    this.loop.cancelWait();
    this.video.pause();
  }

  /** The thumb is let go: playback goes on from there if it was playing and still can. */
  onScrubEnd(): void {
    if (!this.scrubbing) return;
    this.scrubbing = false;
    this.time.set(this.video.currentTime);
    if (this.resumeAfterScrub && !this.failed()) void this.play();
    this.resumeAfterScrub = false;
  }

  // --- The part on the timeline ---

  /** The timeline changed the part: stops playback, shows the frame, turns the loop on. */
  onRangeChange(change: RangeChange): void {
    this.changeRange(change.range, change.frameAt);
  }

  /** The timeline is done with a change: saved, and said for a pointer (a key says it itself). */
  onRangeDone(via: 'pointer' | 'key'): void {
    this.persist();
    if (via === 'pointer') this.announce(`Loop on. ${this.loopText()}`);
  }

  /** A nudge of an edge from the options, like a key on its handle. */
  nudgeLoop(part: 'start' | 'end', seconds: number): void {
    if (!this.ready()) return;
    const range = this.loopRange();
    const time = (part === 'start' ? range.start : range.end) + seconds;
    const next = dragLoopEdge(range, part, time, this.duration());
    if (this.changeRange(next, part === 'end' ? next.end : next.start)) {
      this.persist();
      this.announce(`Loop on. ${this.loopText()}`);
    }
  }

  /** Back to the whole recording, without a loop. */
  clearLoop(): void {
    this.loop.cancelWait();
    this.loopEnabled.set(false);
    this.rangeChosen.set(false);
    this.loopRange.set(fullRange(this.duration()));
    this.syncLoop();
    this.persist();
    this.announce('Loop cleared');
  }

  /** Only a part that is different is acted on: playback stops, the frame shows, the wait ends. */
  private changeRange(next: LoopRange, frameAt: number): boolean {
    const range = this.loopRange();
    if (next.start === range.start && next.end === range.end) return false;
    this.loopRange.set(next);
    this.rangeChosen.set(true);
    this.loopEnabled.set(true);
    this.syncLoop();
    this.showFrameAt(frameAt);
    return true;
  }

  /** Stops first, like the frame steps: playing on from the end of the loop would bounce back. */
  private showFrameAt(time: number): void {
    this.video.pause();
    this.seekTo(time);
  }

  // --- Keys ---

  onKeydown(event: KeyboardEvent): void {
    // A dialog over the page (Delete recording?) has the keyboard: no play, seek or Escape here.
    if (anyModalOpen()) return;
    this.stageInput.onKey();
    const used = this.useKey(event);
    if (used) event.preventDefault();
    this.stageInput.afterKey(event, used);
  }

  private useKey(event: KeyboardEvent): boolean {
    if (event.key === 'Escape' && this.onEscape(event)) return true;
    if (!this.stageInput.takesFromHidden(event)) return handlePlayerShortcut(event, this);
    // Enter only brings the controls back; Space plays or pauses, as without a focus.
    return event.key === 'Enter' || handlePlayerShortcut(event, this, 'other');
  }

  /**
   * A click plays or pauses, but not beside the buttons of the countdown or of a failure. A tap
   * shows or hides the controls: Play is there for a finger.
   */
  onStageClick(event: MouseEvent): void {
    const by = this.stageInput.clickOnPicture(event);
    if (by === 'touch') this.stageInput.tap();
    else if (by === 'mouse' && this.centre() === 'transport') this.togglePlay();
  }

  /** The two clicks before it played and paused again, or did nothing during a countdown. */
  onStageDoubleClick(event: MouseEvent): void {
    if (this.stageInput.clickOnPicture(event) !== 'mouse' || !this.canFullscreen()) return;
    this.toggleFullscreen();
  }

  /** Escape closes the list of keys, then the options. Typing and full screen keep theirs. */
  private onEscape(event: KeyboardEvent): boolean {
    if (event.defaultPrevented || event.isComposing || this.doc.fullscreenElement) return false;
    if (focusKind(event.target) === 'text') return false;
    // A held key must not close the list and then the options in one go: it is used, not acted on.
    if (event.repeat) return this.shortcutsOpen() || this.optionsOpen();
    if (this.shortcutsOpen()) {
      const list = this.popover();
      list.close(list.contains(event.target) || event.target === this.doc.body);
      return true;
    }
    if (this.optionsOpen()) {
      this.setOptionsOpen(false);
      return true;
    }
    return false;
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
    // A reload also says that the length is gone: nothing has arrived with that.
    if (length > 0 || this.video.readyState > 0) this.arrived.set(true);
    // retry() reloads and reports a duration that is not there yet: what was set stays.
    if (length === 0) return;
    const range = this.loopRange();
    this.loopRange.set(range.end > range.start ? fitLoop(range, length) : fullRange(length));
    this.syncLoop();
    this.applyRate();
    this.video.muted = this.muted();
    // The options were opened before the length was known.
    if (this.optionsOpen()) this.ensurePart();
  }

  /** The options are open: the remembered part, or else 5 s before the position to 10 s after it. */
  private ensurePart(): void {
    if (this.ready() && !this.rangeChosen()) this.setLoopEnabled(true);
  }

  /** The browser stops loading for now. With nothing loaded and nobody playing, it waits for Play. */
  onSuspend(): void {
    if (this.video.readyState === 0 && this.video.paused) this.waitsForPlay.set(true);
  }

  onProgress(): void {
    this.updateBuffered();
  }

  onSeeked(): void {
    this.onCanPlay();
    this.updateBuffered();
  }

  private updateBuffered(): void {
    const ranges = this.video.buffered;
    const time = this.video.currentTime;
    let end = 0;
    for (let i = 0; i < (ranges?.length ?? 0); i++) {
      if (ranges.start(i) <= time + 0.5 && ranges.end(i) >= time) end = ranges.end(i);
    }
    this.bufferedEnd.set(end);
  }

  onTimeUpdate(): void {
    if (this.scrubbing) return;
    const time = this.video.currentTime;
    this.time.set(time);
    this.updateBuffered();
    this.loop.check(time);
  }

  onPlay(): void {
    // Played from somewhere else, as the iPhone's full screen player: the person goes on now.
    this.loop.cancelWait();
    this.waitsForPlay.set(false);
    this.started.set(true);
    this.playing.set(true);
    // Asked to play, a broken recording says so too, and does not.
    if (!this.video.error) this.failed.set(false);
    this.watchFrames();
  }

  onPause(): void {
    // The recording ends with the part: its `ended` event comes next, and the loop goes on from there.
    this.restarting.set(this.video.ended && this.loopEnabled());
    this.playing.set(false);
    this.time.set(this.video.currentTime);
    this.stopWatchingFrames();
  }

  onEnded(): void {
    this.onPause();
    this.loop.ended();
    if (this.loop.waiting) this.restarting.set(false);
    // The end of the recording, not of a part that starts again.
    if (!this.loopEnabled()) this.stageInput.controls.wake();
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
    // No repeat to count down to.
    this.loop.cancelWait();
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
    const on = this.doc.fullscreenElement === this.host.nativeElement;
    this.fullscreen.set(on);
    // The options are a page of their own and have no room in full screen.
    if (on) this.setOptionsOpen(false);
    this.stageInput.controls.wake();
  }

  retry(): void {
    this.beforeLoading();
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

  /** The loop plays its next repeat. */
  private async playAgain(): Promise<void> {
    this.restarting.set(true);
    try {
      await this.video.play();
    } finally {
      this.restarting.set(false);
    }
  }

  private applyRate(): void {
    const video = this.video;
    // A new source starts at defaultPlaybackRate.
    video.defaultPlaybackRate = this.rate();
    video.playbackRate = this.rate();
  }

  /** Nothing of the recording is there, and it has not been played: the first time, and again. */
  private beforeLoading(): void {
    this.playing.set(false);
    this.restarting.set(false);
    this.started.set(false);
    this.arrived.set(false);
    this.waitsForPlay.set(false);
    this.failed.set(false);
  }

  private reset(): void {
    this.stopWatchingFrames();
    this.beforeLoading();
    this.time.set(0);
    this.bufferedEnd.set(0);
    this.duration.set(0);
    this.frameSeconds.set(DEFAULT_FRAME_SECONDS);
    this.lastFrame = null;
    // A recording opens at normal speed with the sound on, with only its loop remembered.
    this.scrubbing = false;
    this.resumeAfterScrub = false;
    this.stageInput.reset();
    // Said only if there was something to say: not at the first render of every recording.
    if (this.optionsOpen()) this.optionsOpenChange.emit(false);
    this.optionsOpen.set(false);
    this.shortcutsOpen.set(false);
    this.savedApplied = false;
    this.soundChosen = false;
    this.rate.set(NORMAL_PLAYBACK_RATE);
    this.muted.set(false);
    const id = this.videoId();
    const saved = id ? this.store.get(id) : null;
    this.loopEnabled.set(!!saved?.range);
    this.rangeChosen.set(!!saved?.range);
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
      this.rangeChosen.set(true);
      this.loopRange.set(this.ready() ? fitLoop(saved.range, this.duration()) : saved.range);
    }
    this.loopEnabled.set(!!saved.range || this.rangeChosen());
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
      range: this.rangeChosen() && range.end > range.start ? range : null,
      enabled: this.loopEnabled(),
      pauseSeconds: this.loopPause(),
      rate: inOptions ? this.rate() : (stored?.rate ?? NORMAL_PLAYBACK_RATE),
      muted: inOptions ? this.muted() : (stored?.muted ?? false),
    };
    if (stored && settingsText(settings) === settingsText(stored)) return;
    // Everything as a new recording has it: no record is worth keeping, or making.
    if (
      !settings.range &&
      !settings.enabled &&
      settings.pauseSeconds === 0 &&
      settings.rate === NORMAL_PLAYBACK_RATE &&
      !settings.muted
    ) {
      if (stored) this.store.forget(id);
      return;
    }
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
    if (this.scrubbing) return;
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
function lazyMedia(video: () => HTMLVideoElement, play: () => Promise<void>): LoopMedia {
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
    play,
    pause: () => video().pause(),
  };
}
