import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  Renderer2,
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
import { ControlsVisibility } from './controls-visibility';
import { PLAYER_SHORTCUTS, PlayerCommands, handlePlayerShortcut } from './player-shortcuts';
import { LoopPanel } from './loop-panel';
import { ShortcutList } from './shortcut-list';
import { SpeedControl } from './speed-control';
import { RangeChange, Timeline } from './timeline';
import { Transport } from './transport';
import { anyModalOpen } from '../../../shared/ui/modal/modal';

/** Most waits, as after every seek, are shorter than this, and a flashing spinner is worse than none. */
const BUFFERING_DELAY_MS = 300;
/** Page Up and Page Down on the position slider. */
const LONG_STEP_SECONDS = 10;

let nextId = 0;
/**
 * A desktop with a mouse: the screens that have the button for the list of keys; the style sheet
 * says the same.
 */
const SHORTCUTS_QUERY = '(hover: hover) and (pointer: fine) and (min-width: 1024px)';

/** iOS Safari can only show the <video> itself in full screen. */
type AppleVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/**
 * A player for learning steps: its own controls over the picture, a speed between
 * quarter and double, steps of one frame or one second, a part that repeats with time to get
 * ready in between, and keyboard shortcuts.
 */
@Component({
  selector: 'app-practice-player',
  imports: [LoopPanel, ShortcutList, SpeedControl, Timeline, ToolButton, Transport],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './practice-player.html',
  styleUrls: ['./practice-player.scss', './practice-player.controls.scss'],
  host: {
    '[class.has-options]': 'optionsOpen()',
    '[class.is-idle]': 'controls.hidden()',
    '(document:keydown)': 'onKeydown($event)',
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
  private readonly renderer = inject(Renderer2);
  /** What listens while the list of keys is open: and nothing otherwise. */
  private stopWatchingShortcuts: (() => void) | null = null;
  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly videoRef = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  private readonly stageRef = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly layerRef = viewChild.required<ElementRef<HTMLElement>>('layer');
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
  /** Something on the timeline is held. */
  private readonly dragging = signal(false);
  /** One of the controls has the focus, and not because it was clicked. */
  private readonly keyboardFocus = signal(false);
  /** What the person used last, to tell a focus from the keyboard from one that a click left. */
  private lastInput: 'key' | 'pointer' = 'key';
  private lastPointer = 'mouse';
  /**
   * The controls go away a few seconds after the last touch, also while paused: a dancer stops to
   * look at a position, and nothing may lie over it.
   */
  readonly controls = new ControlsVisibility(
    () =>
      !this.started() ||
      this.loading() ||
      this.failed() ||
      this.shortcutsOpen() ||
      this.dragging() ||
      (this.keyboardFocus() && !this.shownPlaying()),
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
  readonly shortcutsId = `practice-shortcuts-${nextId++}`;

  readonly loopEnabled = signal(false);
  /** A part was chosen or remembered; otherwise the loop is the whole recording and saves no range. */
  readonly rangeChosen = signal(false);
  /** The whole recording until a part is chosen. */
  readonly loopRange = signal<LoopRange>({ start: 0, end: 0 });
  /** Seconds between repeats. */
  readonly loopPause = signal(0);
  readonly loopWait = signal<LoopWait>({ waiting: false, secondsLeft: 0 });
  /** During the pause between repeats the video stands, but the loop goes on. */
  readonly shownPlaying = computed(() => this.playing() || this.loopWait().waiting);
  /** The countdown and the message of a failure take the place of the buttons in the middle. */
  readonly centreFree = computed(() => !this.loopWait().waiting && !this.failed());
  /** Up to where the recording is loaded from the playhead, in seconds. */
  readonly bufferedEnd = signal(0);

  readonly startLabel = computed(() =>
    this.loopEnabled() && this.rangeChosen() ? 'Back to start of loop' : 'Back to start',
  );

  /** Something has arrived, or play was pressed: Loading must not hang on a browser that waits. */
  private readonly loadSettled = signal(false);
  /** The recording is on its way and its length is not known yet. */
  readonly loading = computed(() => !this.ready() && !this.loadSettled() && !this.failed());

  readonly ready = computed(() => this.duration() > 0);
  readonly positionText = computed(
    () => `${formatTime(this.time())} of ${formatTime(this.duration())}`,
  );

  private readonly loop = new LoopRunner(
    lazyMedia(() => this.video),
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
    effect(() => {
      if (this.controls.hidden()) untracked(() => this.dropPointerFocus());
    });
    // What had the focus can be gone with the buttons that changed: nothing then holds the controls.
    effect(() => {
      const waiting = this.loopWait().waiting;
      this.centreFree();
      this.fullscreen();
      untracked(() => this.keepFocus(waiting));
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
      this.unwatchShortcuts();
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

  toggleShortcuts(): void {
    if (this.shortcutsOpen()) {
      this.closeShortcuts(true);
      return;
    }
    this.shortcutsOpen.set(true);
    this.watchShortcuts();
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(`#${this.shortcutsId}`)?.focus(),
      { injector: this.injector },
    );
  }

  /** Closes the list of keys; the focus goes back to its button when asked. */
  closeShortcuts(returnFocus: boolean): void {
    if (!this.shortcutsOpen()) return;
    this.shortcutsOpen.set(false);
    this.unwatchShortcuts();
    if (returnFocus) {
      this.host.nativeElement
        .querySelector<HTMLElement>(`button[aria-controls="${this.shortcutsId}"]`)
        ?.focus();
    }
  }

  /**
   * While the list is open: a click or a move of the focus elsewhere puts it away, and so does a
   * screen that no longer has the button for it (a tablet turned, a window made narrow).
   */
  private watchShortcuts(): void {
    this.unwatchShortcuts();
    const stops = [
      this.renderer.listen('document', 'click', (event: MouseEvent) => this.onDocumentClick(event)),
      this.renderer.listen('document', 'focusout', (event: FocusEvent) => {
        // No new target is a window that lost the focus, not a person who went elsewhere.
        if (event.relatedTarget instanceof Node && !this.inShortcuts(event.relatedTarget)) {
          this.closeShortcuts(false);
        }
      }),
    ];
    const query = this.doc.defaultView?.matchMedia?.(SHORTCUTS_QUERY);
    if (query) {
      const changed = (event: { matches: boolean }) => {
        if (!event.matches) this.closeShortcuts(false);
      };
      query.addEventListener('change', changed);
      stops.push(() => query.removeEventListener('change', changed));
    }
    this.stopWatchingShortcuts = () => stops.forEach((stop) => stop());
  }

  private isDesktop(): boolean {
    return this.doc.defaultView?.matchMedia?.(SHORTCUTS_QUERY).matches === true;
  }

  private unwatchShortcuts(): void {
    this.stopWatchingShortcuts?.();
    this.stopWatchingShortcuts = null;
  }

  /** Whether a node is the list of keys, or the button that opens it. */
  private inShortcuts(node: Node): boolean {
    const root = this.host.nativeElement;
    return (
      !!root.querySelector(`#${this.shortcutsId}`)?.contains(node) ||
      !!root.querySelector(`button[aria-controls="${this.shortcutsId}"]`)?.contains(node)
    );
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

  /** The thumb is let go: playback goes on from there if it was playing. */
  onScrubEnd(): void {
    if (!this.scrubbing) return;
    this.scrubbing = false;
    this.time.set(this.video.currentTime);
    if (this.resumeAfterScrub) void this.play();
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
    this.lastInput = 'key';
    const used =
      event.key === 'Escape' && this.onEscape(event) ? true : handlePlayerShortcut(event, this);
    if (used) event.preventDefault();
    if (this.wakesControls(event, used)) this.controls.wake();
  }

  /** The keys of the player do, but not a step of one frame: that frame is what is looked at. */
  private wakesControls(event: KeyboardEvent, used: boolean): boolean {
    if (used) return event.shiftKey || !(event.key === 'ArrowLeft' || event.key === 'ArrowRight');
    // Other keys are for the rest of the page, as typing a comment, unless there is nothing else.
    return (
      this.fullscreen() ||
      (event.target instanceof Node && this.layerRef().nativeElement.contains(event.target))
    );
  }

  // --- When the controls show ---

  /** A mouse shows them wherever it is on the picture; a finger there is a tap or a scroll. */
  onStagePointer(event: PointerEvent): void {
    if (event.type === 'pointerdown') {
      this.lastInput = 'pointer';
      this.lastPointer = event.pointerType || 'mouse';
    }
    const onControls =
      event.target instanceof Node && this.layerRef().nativeElement.contains(event.target);
    if (onControls || (event.pointerType || 'mouse') === 'mouse') this.controls.wake();
  }

  onStageLeave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') this.controls.rest();
  }

  /** A click plays or pauses. A tap shows or hides the controls: Play is there for a finger. */
  onPictureClick(): void {
    if (this.lastPointer === 'mouse') this.togglePlay();
    else if (this.controls.hidden()) this.controls.wake();
    else this.controls.rest();
  }

  /** The two clicks before it played and paused again. */
  onPictureDoubleClick(): void {
    if (this.lastPointer === 'mouse' && this.canFullscreen()) this.toggleFullscreen();
  }

  onDragChange(dragging: boolean): void {
    // The timeline keeps the press on a handle to itself.
    if (dragging) this.lastInput = 'pointer';
    this.dragging.set(dragging);
  }

  onControlsFocus(): void {
    if (this.lastInput !== 'key') return;
    this.keyboardFocus.set(true);
    this.controls.wake();
  }

  onControlsBlur(): void {
    this.keyboardFocus.set(false);
  }

  /**
   * The controls hide with the focus that a click left on one of them: without it Space plays
   * again. A handle on the timeline stays in use while the options are open.
   */
  private dropPointerFocus(): void {
    const active = this.doc.activeElement;
    if (this.keyboardFocus() || !(active instanceof HTMLElement)) return;
    if (!this.layerRef().nativeElement.contains(active)) return;
    if (this.optionsOpen() && this.footRef().nativeElement.contains(active)) return;
    active.blur();
  }

  /** The countdown takes the place of Play and gives it back: the keyboard stays on that spot. */
  private keepFocus(waiting: boolean): void {
    const root = this.host.nativeElement;
    const before = root.querySelector(waiting ? 'app-transport' : '.is-countdown');
    const follow = this.lastInput === 'key' && !!before?.contains(this.doc.activeElement);
    afterNextRender(
      () => {
        if (follow) {
          root
            .querySelector<HTMLElement>(waiting ? '.is-countdown .is-pause' : 'app-transport .play')
            ?.focus();
        }
        if (!this.layerRef().nativeElement.contains(this.doc.activeElement)) {
          this.keyboardFocus.set(false);
        }
      },
      { injector: this.injector },
    );
  }

  /** Escape closes the list of keys, then the options. Typing and full screen keep theirs. */
  private onEscape(event: KeyboardEvent): boolean {
    if (event.defaultPrevented || event.isComposing || this.doc.fullscreenElement) return false;
    if (focusKind(event.target) === 'text') return false;
    // A held key must not close the list and then the options in one go: it is used, not acted on.
    if (event.repeat) return this.shortcutsOpen() || this.optionsOpen();
    const inside = (id: string) =>
      !!(event.target instanceof Node && this.doc.getElementById(id)?.contains(event.target));
    if (this.shortcutsOpen()) {
      this.closeShortcuts(inside(this.shortcutsId) || event.target === this.doc.body);
      return true;
    }
    if (this.optionsOpen()) {
      this.setOptionsOpen(false);
      return true;
    }
    return false;
  }

  /** A click anywhere else puts the list of keys away. */
  onDocumentClick(event: MouseEvent): void {
    if (!this.shortcutsOpen() || !(event.target instanceof Node)) return;
    if (!this.inShortcuts(event.target)) this.closeShortcuts(false);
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
    if (this.video.readyState > 0) this.loadSettled.set(true);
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
    this.loadSettled.set(true);
    this.started.set(true);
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
    // The end of the recording, not of a part that starts again.
    if (!this.loopEnabled()) this.controls.wake();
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
    const on = this.doc.fullscreenElement === this.host.nativeElement;
    this.fullscreen.set(on);
    // The options are a page of their own and have no room in full screen.
    if (on) this.setOptionsOpen(false);
    this.controls.wake();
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
    this.bufferedEnd.set(0);
    this.duration.set(0);
    this.playing.set(false);
    this.failed.set(false);
    this.frameSeconds.set(DEFAULT_FRAME_SECONDS);
    this.lastFrame = null;
    // A recording opens at normal speed with the sound on, with only its loop remembered.
    this.scrubbing = false;
    this.resumeAfterScrub = false;
    this.dragging.set(false);
    this.started.set(false);
    this.loadSettled.set(false);
    // Said only if there was something to say: not at the first render of every recording.
    if (this.optionsOpen()) this.optionsOpenChange.emit(false);
    this.optionsOpen.set(false);
    this.shortcutsOpen.set(false);
    this.unwatchShortcuts();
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
