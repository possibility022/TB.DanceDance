import { DOCUMENT } from '@angular/common';
import { Injector, afterNextRender, effect, inject, signal, untracked } from '@angular/core';

import { ControlsVisibility } from './controls-visibility';

/** The elements it looks at; there once the player is on the page. */
export interface StageParts {
  readonly stage: () => HTMLElement;
  /** The controls, all of them. */
  readonly layer: () => HTMLElement;
  /** The timeline and what is under it. */
  readonly foot: () => HTMLElement;
}

/** What the player knows; read as signals. */
export interface StageState {
  /** The controls stay whatever the person does: nothing has played yet, or it failed. */
  readonly held: () => boolean;
  readonly playing: () => boolean;
  readonly fullscreen: () => boolean;
  /** The foot stays in view while the rest hides. */
  readonly footStays: () => boolean;
  /** What stands in the middle of the picture. */
  readonly centre: () => StageCentre;
}

/** A pen taps like a finger. */
export type PressedBy = 'mouse' | 'touch';

export type StageCentre = 'transport' | 'countdown' | 'failed';

/** Where the focus goes when one of them takes the place of another. */
const CENTRES: Record<StageCentre, { readonly area: string; readonly focus: string }> = {
  transport: { area: 'app-transport', focus: 'app-transport .play' },
  countdown: { area: '.is-countdown', focus: '.is-countdown .is-pause' },
  failed: { area: '.is-failed', focus: '.is-failed button' },
};

/** On their own they are the start of something else, like Shift and an arrow, or a screenshot. */
const MODIFIERS = ['Shift', 'Control', 'Alt', 'Meta'];

/**
 * What the person does over the picture, with a pointer, a finger, a key or the focus, and what that
 * means for the controls: when they show, and where the focus is.
 * Made in an injection context, like a field of a component.
 */
export class StageInput {
  private readonly doc = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  /** Something on the timeline is held. */
  readonly dragging = signal(false);
  /** Where the focus is among the controls, when it is not there because of a click. */
  private readonly keyboardFocus = signal<'foot' | 'elsewhere' | null>(null);
  /** What was used last, to tell a focus from the keyboard from one that a click left. */
  private lastInput: 'key' | 'pointer' = 'key';
  /** Where the last press began, and with what. Without one, as from a screen reader: like a mouse. */
  private press: { readonly onPicture: boolean; readonly by: PressedBy } = {
    onPicture: true,
    by: 'mouse',
  };
  private centre: StageCentre = 'transport';
  /** Space or Enter, from the press that was meant for no button until it is let go. */
  private takenKey: string | null = null;
  /** The player puts the focus somewhere itself: no sign of the person. */
  private movingFocus = false;

  /**
   * The controls go away a few seconds after the last touch, also while paused: a dancer stops to
   * look at a position, and nothing may lie over it.
   */
  readonly controls: ControlsVisibility;

  constructor(
    private readonly parts: StageParts,
    private readonly player: StageState,
  ) {
    this.controls = new ControlsVisibility(
      () => this.player.held() || this.dragging(),
      () => this.focusNeedsControls() && !this.player.playing(),
    );
    effect(() => {
      if (this.controls.hidden()) untracked(() => this.dropPointerFocus());
    });
    // What had the focus can be gone with the buttons that changed: nothing then holds the controls.
    effect(() => {
      const centre = this.player.centre();
      this.player.fullscreen();
      untracked(() => this.keepFocus(centre));
    });
  }

  /** A foot that stays shows the focus in it without the rest. */
  private focusNeedsControls(): boolean {
    const focus = this.keyboardFocus();
    return focus === 'elsewhere' || (focus === 'foot' && !this.player.footStays());
  }

  /** Another recording: nothing is held any more. */
  reset(): void {
    this.dragging.set(false);
  }

  // --- Pointer ---

  /** A mouse shows them wherever it is on the picture; a finger there is a tap or a scroll. */
  onPointer(event: PointerEvent): void {
    if (event.type === 'pointerdown') {
      this.lastInput = 'pointer';
      this.press = {
        onPicture: this.isPicture(event.target),
        by: (event.pointerType || 'mouse') === 'mouse' ? 'mouse' : 'touch',
      };
    }
    if (this.inLayer(event.target) || (event.pointerType || 'mouse') === 'mouse') {
      this.controls.wake();
    }
  }

  onLeave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') this.controls.rest();
  }

  /**
   * What clicked on the picture, or null for a click on something else. Where the press began
   * counts: it brings up the controls, one of them can lie under the pointer when it is let go, and
   * the click is then on the stage around both. A press on a button that ends beside it is no click.
   */
  clickOnPicture(event: MouseEvent): PressedBy | null {
    return this.press.onPicture && this.isPicture(event.target) ? this.press.by : null;
  }

  /** A tap on the picture shows or hides the controls. */
  tap(): void {
    if (this.controls.hidden()) this.controls.wake();
    else this.controls.rest();
  }

  /** The timeline keeps the press on a handle to itself, and says here that something is held. */
  onDragChange(dragging: boolean): void {
    if (dragging) {
      this.lastInput = 'pointer';
      this.press = { ...this.press, onPicture: false };
    }
    this.dragging.set(dragging);
  }

  // --- Keys ---

  onKey(): void {
    this.lastInput = 'key';
  }

  /**
   * Space and Enter on a button that is hidden are not for it: nobody presses what cannot be seen.
   * True for the whole press, though the controls come back during it.
   */
  takesFromHidden(event: KeyboardEvent): boolean {
    if (event.repeat) return event.key === this.takenKey;
    this.takenKey = null;
    if (event.key !== ' ' && event.key !== 'Enter') return false;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return false;
    if (!this.controls.hidden() || !this.inLayer(event.target)) return false;
    if (this.player.footStays() && this.inFoot(event.target)) return false;
    this.takenKey = event.key;
    return true;
  }

  /** Some browsers press a button when Space is let go, whatever became of the key before. */
  onKeyUp(event: KeyboardEvent): void {
    if (event.key !== this.takenKey) return;
    this.takenKey = null;
    event.preventDefault();
  }

  /** After a key: `used` when the player did something with it. */
  afterKey(event: KeyboardEvent, used: boolean): void {
    if (this.wakesControls(event, used)) this.controls.wake();
  }

  /**
   * The keys of the player do, but not a step of one frame, or of an edge of the part while the
   * options are open: that picture is what is looked at.
   */
  private wakesControls(event: KeyboardEvent, used: boolean): boolean {
    const { key, target } = event;
    if (MODIFIERS.includes(key)) return false;
    if ((key === 'ArrowLeft' || key === 'ArrowRight') && !event.shiftKey) return false;
    if (key.startsWith('Arrow') && this.player.footStays() && isLoopHandle(target)) return false;
    // Other keys are for the rest of the page, as typing a comment, unless there is nothing else.
    return used || this.player.fullscreen() || this.inLayer(target);
  }

  // --- Focus ---

  onFocusIn(event: FocusEvent): void {
    if (this.lastInput !== 'key') return;
    this.keyboardFocus.set(this.inFoot(event.target) ? 'foot' : 'elsewhere');
    if (!this.movingFocus) this.controls.wake();
  }

  onFocusOut(): void {
    this.keyboardFocus.set(null);
  }

  /**
   * The controls hide with the focus that a click left on one of them: without it Space plays
   * again. A handle on the timeline stays in use while the foot stays.
   */
  private dropPointerFocus(): void {
    const active = this.doc.activeElement;
    if (this.keyboardFocus() || !(active instanceof HTMLElement) || !this.inLayer(active)) return;
    if (this.player.footStays() && this.inFoot(active)) return;
    active.blur();
  }

  /** What takes the place of Play in the middle takes its focus, and gives it back. */
  private keepFocus(centre: StageCentre): void {
    const from = this.parts.stage().querySelector(CENTRES[this.centre].area);
    const follow =
      this.lastInput === 'key' &&
      centre !== this.centre &&
      !!from?.contains(this.doc.activeElement);
    this.centre = centre;
    afterNextRender(
      () => {
        if (follow) {
          this.movingFocus = true;
          this.parts.stage().querySelector<HTMLElement>(CENTRES[centre].focus)?.focus();
          this.movingFocus = false;
        }
        if (!this.inLayer(this.doc.activeElement)) this.keyboardFocus.set(null);
      },
      { injector: this.injector },
    );
  }

  /** The video, or the black round it. */
  private isPicture(target: EventTarget | null): boolean {
    return target === this.parts.stage() || target instanceof HTMLVideoElement;
  }

  private inLayer(target: EventTarget | null): boolean {
    return target instanceof Node && this.parts.layer().contains(target);
  }

  private inFoot(target: EventTarget | null): boolean {
    return target instanceof Node && this.parts.foot().contains(target);
  }
}

function isLoopHandle(target: EventTarget | null): boolean {
  return target instanceof Element && target.classList.contains('loop-handle');
}
