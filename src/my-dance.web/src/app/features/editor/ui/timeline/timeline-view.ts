import { Injectable, Injector, afterNextRender, computed, inject, signal } from '@angular/core';

import { EditorSession } from '../editor-session';
import { GUTTER, MAX_SCALE, fitScale, levelToScale, scaleToLevel } from './timeline-math';

/** Scrolling by less than this does not ask for other thumbnails or ruler marks. */
const WINDOW_STEP = 256;

/** Zoom and scroll position of the timeline. Pixels are counted from the start of the first clip. */
@Injectable()
export class TimelineView {
  private readonly session = inject(EditorSession);
  private readonly injector = inject(Injector);
  private scroller: HTMLElement | null = null;

  readonly viewportWidth = signal(0);
  readonly scrollLeft = signal(0);

  /** Null keeps the whole edit in view. */
  private readonly chosenScale = signal<number | null>(null);
  /** Set during a drag: the ground must not move under the pointer. */
  private readonly heldScale = signal<number | null>(null);

  readonly fit = computed(() => fitScale(this.session.duration(), this.viewportWidth()));
  readonly scale = computed(
    () => this.heldScale() ?? Math.max(this.fit(), Math.min(MAX_SCALE, this.chosenScale() ?? 0)),
  );
  readonly level = computed(() => scaleToLevel(this.scale(), this.fit()));
  readonly width = computed(() => this.session.duration() * this.scale() + 2 * GUTTER);

  /** Moves everything sideways while the start of a clip is dragged, so it stays under the pointer. */
  readonly shift = signal(0);

  /** The visible part and some more on both sides, in steps, so that it changes rarely. */
  readonly window = computed(
    () => {
      const from = this.scrollLeft() - GUTTER - this.shift();
      const start = Math.floor(from / WINDOW_STEP) - 1;
      const end = Math.ceil((from + this.viewportWidth()) / WINDOW_STEP) + 1;
      return { from: start * WINDOW_STEP, to: end * WINDOW_STEP };
    },
    { equal: (a, b) => a.from === b.from && a.to === b.to },
  );

  connect(scroller: HTMLElement): void {
    this.scroller = scroller;
    this.viewportWidth.set(scroller.clientWidth);
  }

  onScroll(): void {
    if (this.scroller) this.scrollLeft.set(this.scroller.scrollLeft);
  }

  /** Timeline seconds under a pointer. Can be outside the edit. */
  timeAt(clientX: number): number {
    const x = this.positionInView(clientX) + this.scrollLeft() - GUTTER - this.shift();
    return x / this.scale();
  }

  /** Pixels from the left edge of the visible part. */
  positionInView(clientX: number): number {
    return clientX - (this.scroller?.getBoundingClientRect().left ?? 0);
  }

  isVisible(time: number): boolean {
    const x = time * this.scale() + GUTTER - this.scrollLeft();
    return x >= 0 && x <= this.viewportWidth();
  }

  /** Scrolls only when needed. While playing it turns a page instead of creeping along. */
  reveal(time: number, turnPage = false): void {
    if (this.isVisible(time)) return;
    const x = time * this.scale() + GUTTER;
    const isLeft = x < this.scrollLeft();
    const margin = this.viewportWidth() * 0.1;
    this.scrollTo(isLeft || turnPage ? x - margin : x - this.viewportWidth() + margin);
  }

  zoomToFit(): void {
    this.chosenScale.set(null);
  }

  zoomToLevel(level: number, anchor?: { time: number; x: number }): void {
    const { time, x } = anchor ?? this.defaultAnchor();
    this.chosenScale.set(level <= 0 ? null : levelToScale(Math.min(1, level), this.fit()));
    const left = time * this.scale() + GUTTER - x;
    this.scrollAfterRender(left);
  }

  /** `clientX` is the place that should stay where it is. */
  zoomBy(levels: number, clientX?: number): void {
    const anchor =
      clientX === undefined
        ? undefined
        : { time: this.timeAt(clientX), x: this.positionInView(clientX) };
    this.zoomToLevel(this.level() + levels, anchor);
  }

  holdScale(): void {
    this.heldScale.set(this.scale());
  }

  releaseScale(): void {
    const left = this.scrollLeft() - this.shift();
    const shifted = this.shift() !== 0;
    this.shift.set(0);
    this.heldScale.set(null);
    if (shifted) this.scrollAfterRender(left);
  }

  scrollBy(pixels: number): void {
    this.scrollTo(this.scrollLeft() + pixels);
  }

  private scrollTo(left: number): void {
    if (!this.scroller) return;
    this.scroller.scrollLeft = left;
    this.onScroll();
  }

  /** The content first has to get its new width. */
  private scrollAfterRender(left: number): void {
    afterNextRender({ write: () => this.scrollTo(left) }, { injector: this.injector });
  }

  private defaultAnchor(): { time: number; x: number } {
    const playhead = this.session.player.time();
    const centre = this.viewportWidth() / 2;
    const toX = (time: number) => time * this.scale() + GUTTER - this.scrollLeft();
    return this.isVisible(playhead)
      ? { time: playhead, x: toX(playhead) }
      : { time: (centre + this.scrollLeft() - GUTTER) / this.scale(), x: centre };
  }
}
