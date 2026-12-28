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
const CENTRES: Partial<Record<StageCentre, { readonly area: string; readonly focus: string }>> = {
  transport: { area: 'app-transport', focus: 'app-transport .play' },
  countdown: { area: '.is-countdown', focus: '.is-countdown .is-pause' },
};

/**
 * What the person does over the picture, with a pointer, a finger, a key or the focus, and what that
 * means for the controls: when they show, and where the focus is.
 * Made in an injection context, like a field of a component.
 */
export class StageInput {
  private readonly doc = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  /** One of the controls has the focus, and not because it was clicked. */
  private readonly keyboardFocus = signal(false);
  /** Something on the timeline is held. */
  private readonly dragging = signal(false);
  /** What was used last, to tell a focus from the keyboard from one that a click left. */
  private lastInput: 'key' | 'pointer' = 'key';
  /** Where the last press began, and with what. Without one, as from a screen reader: like a mouse. */
  private press: { readonly onPicture: boolean; readonly by: PressedBy } = {
    onPicture: true,
    by: 'mouse',
  };
  private centre: StageCentre = 'transport';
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
      () => this.keyboardFocus() && !this.player.playing(),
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

  /** After a key: `used` when the player did something with it. */
  afterKey(event: KeyboardEvent, used: boolean): void {
    if (this.wakesControls(event, used)) this.controls.wake();
  }

  /** The keys of the player do, but not a step of one frame: that frame is what is looked at. */
  private wakesControls(event: KeyboardEvent, used: boolean): boolean {
    if (used) return event.shiftKey || !(event.key === 'ArrowLeft' || event.key === 'ArrowRight');
    // Other keys are for the rest of the page, as typing a comment, unless there is nothing else.
    return this.player.fullscreen() || this.inLayer(event.target);
  }

  // --- Focus ---

  onFocusIn(): void {
    if (this.lastInput !== 'key') return;
    this.keyboardFocus.set(true);
    if (!this.movingFocus) this.controls.wake();
  }

  onFocusOut(): void {
    this.keyboardFocus.set(false);
  }

  /**
   * The controls hide with the focus that a click left on one of them: without it Space plays
   * again. A handle on the timeline stays in use while the foot stays.
   */
  private dropPointerFocus(): void {
    const active = this.doc.activeElement;
    if (this.keyboardFocus() || !(active instanceof HTMLElement) || !this.inLayer(active)) return;
    if (this.player.footStays() && this.parts.foot().contains(active)) return;
    active.blur();
  }

  /** What takes the place of Play in the middle takes its focus, and gives it back. */
  private keepFocus(centre: StageCentre): void {
    const from = CENTRES[this.centre];
    const to = CENTRES[centre];
    const follow =
      this.lastInput === 'key' &&
      centre !== this.centre &&
      !!from &&
      !!this.parts.stage().querySelector(from.area)?.contains(this.doc.activeElement);
    this.centre = centre;
    afterNextRender(
      () => {
        if (follow && to) {
          this.movingFocus = true;
          this.parts.stage().querySelector<HTMLElement>(to.focus)?.focus();
          this.movingFocus = false;
        }
        if (!this.inLayer(this.doc.activeElement)) this.keyboardFocus.set(false);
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
}
