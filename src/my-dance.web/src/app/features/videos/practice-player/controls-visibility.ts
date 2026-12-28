import { DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';

/** How long the controls stay after the last touch, move or key. */
export const IDLE_CONTROLS_MS = 3000;

/**
 * When the controls over the picture show. They go away a few seconds after the last sign of the
 * person, unless something holds them, and get the full time again once nothing does.
 * Made in an injection context, like a field of a component.
 */
export class ControlsVisibility {
  private readonly idle = signal(false);
  private timer: ReturnType<typeof setTimeout> | null = null;

  readonly hidden = computed(() => this.idle() && !this.held());

  /** @param held reads signals: while it is true the controls stay. */
  constructor(private readonly held: () => boolean) {
    const isHeld = computed(() => held());
    effect(() => {
      if (!isHeld()) untracked(() => this.wake());
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** A touch, a move of the pointer or a key: they show, and hide again after a while. */
  wake(): void {
    this.stop();
    this.idle.set(false);
    this.timer = setTimeout(() => this.idle.set(true), IDLE_CONTROLS_MS);
  }

  /** The person is done with them: gone at once, if nothing holds them. */
  rest(): void {
    this.stop();
    this.idle.set(true);
  }

  private stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
