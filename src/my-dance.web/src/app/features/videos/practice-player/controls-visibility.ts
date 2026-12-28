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
  private readonly stays = computed(() => this.held() || this.kept());

  readonly hidden = computed(() => this.idle() && !this.held());

  /**
   * Both read signals.
   * @param held while it is true the controls are there, and come back for it.
   * @param kept while it is true they do not go away; hidden ones stay hidden.
   */
  constructor(
    private readonly held: () => boolean,
    private readonly kept: () => boolean = () => false,
  ) {
    const isHeld = computed(() => this.held());
    effect(() => {
      const held = isHeld();
      const stays = this.stays();
      untracked(() => {
        if (held) this.idle.set(false);
        if (stays) this.stop();
        else if (!this.idle()) this.wake();
      });
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** A touch, a move of the pointer or a key: they show, and hide again after a while. */
  wake(): void {
    this.stop();
    this.idle.set(false);
    this.timer = setTimeout(() => this.rest(), IDLE_CONTROLS_MS);
  }

  /** The person is done with them: gone at once, unless something holds or keeps them. */
  rest(): void {
    this.stop();
    if (!this.stays()) this.idle.set(true);
  }

  private stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
