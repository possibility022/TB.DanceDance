import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

import {
  LoopRange,
  dragLoopEdge,
  loopBetween,
  loopEdgeBounds,
} from '../../../shared/playback/practice-loop';
import { formatExactTime, formatTime } from '../../../shared/playback/time-text';

/** An arrow on a handle moves it this far, with Shift this far. */
const HANDLE_STEP_SECONDS = 0.1;
const HANDLE_LONG_STEP_SECONDS = 1;
/** Page Up and Page Down. */
const LONG_STEP_SECONDS = 10;
/** A press that moves less than this many pixels is a tap, not the choosing of a part. */
const TAP_PIXELS = 6;

export type EdgeName = 'start' | 'end';
/**
 * `scrub`: the thumb. `inside`: a press on the part, which scrubs like the thumb but, like a tap,
 * only moves after a few pixels. `track`: the empty track, where a drag chooses a part.
 */
type DragKind = 'track' | 'scrub' | 'inside' | EdgeName;

interface Drag {
  readonly kind: DragKind;
  readonly pointerId: number;
  readonly startX: number;
  /** The time under the pointer when it went down. */
  readonly anchor: number;
  moved: boolean;
}

/** What the person did to the part: where it is now and which moment to show. */
export interface RangeChange {
  readonly range: LoopRange;
  readonly frameAt: number;
}

/**
 * The one timeline of the player: the position with the part that repeats on it. A tap moves the
 * position; a drag on the empty track chooses a part; the two handles change it and its body moves
 * it; the thumb is the position and can be dragged. What is under the pointer decides, in this order:
 * handle, thumb, part, empty track.
 */
@Component({
  selector: 'app-timeline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="timeline"
      [class.is-disabled]="!ready()"
      (pointerdown)="down($event, 'track')"
      (pointermove)="move($event)"
      (pointerup)="up($event)"
      (pointercancel)="cancel($event)"
      (lostpointercapture)="cancel($event)"
      (pointerleave)="leave()"
    >
      <div #track class="track">
        <span class="rail"></span>
        <span class="buffered" [style.width.%]="percent(bufferedEnd())"></span>
        <span class="played" [style.width.%]="percent(time())"></span>
        @if (mark(); as mark) {
          <span
            class="loop-part"
            [style.left.%]="mark.left"
            [style.width.%]="mark.width"
            (pointerdown)="down($event, 'inside')"
          ></span>
        }
        <span
          class="thumb"
          role="slider"
          aria-label="Position"
          aria-valuemin="0"
          [attr.aria-valuemax]="duration()"
          [attr.aria-valuenow]="time().toFixed(2)"
          [attr.aria-valuetext]="positionText()"
          [attr.aria-disabled]="ready() ? null : 'true'"
          [attr.tabindex]="ready() ? 0 : -1"
          [style.left.%]="percent(time())"
          (pointerdown)="down($event, 'scrub')"
          (keydown)="positionKey.emit($event)"
        ></span>
        @if (mark(); as mark) {
          @for (part of parts; track part) {
            <span
              class="loop-handle"
              [class.is-end]="part === 'end'"
              role="slider"
              tabindex="0"
              [attr.aria-label]="part === 'start' ? 'Loop start' : 'Loop end'"
              [attr.aria-valuemin]="bounds(part).min.toFixed(2)"
              [attr.aria-valuemax]="bounds(part).max.toFixed(2)"
              [attr.aria-valuenow]="edge(part).toFixed(2)"
              [attr.aria-valuetext]="edgeText(part)"
              [style.left.%]="part === 'start' ? mark.left : mark.left + mark.width"
              (pointerdown)="down($event, part)"
              (keydown)="edgeKey($event, part)"
            ></span>
          }
        }
        @if (ready() ? bubble() : null; as bubble) {
          <span class="bubble" aria-hidden="true" [style.--at]="percent(bubble.time) + '%'">{{
            bubble.text
          }}</span>
        }
      </div>
    </div>
  `,
  styleUrl: './timeline.scss',
})
export class Timeline {
  readonly duration = input.required<number>();
  readonly time = input.required<number>();
  /** False until the length is known: nothing can be done on the timeline. */
  readonly ready = input(false);
  /** Seconds of the recording that are loaded from the start of the position. */
  readonly bufferedEnd = input(0);
  readonly range = input.required<LoopRange>();
  /** Whether the part is shown, with its handles. */
  readonly showLoop = input(false);
  /** Whether a drag on the empty track chooses a part; otherwise it moves the position. The handles stay. */
  readonly selecting = input(true);
  readonly positionText = input('');

  /** A tap, or the thumb dragged: go to this second. */
  readonly seek = output<number>();
  /** The part changed, while it is being dragged or after a key. */
  readonly rangeChange = output<RangeChange>();
  /** The change is finished: from a drag or from a key. */
  readonly rangeDone = output<'pointer' | 'key'>();
  /** The thumb is taken and let go: playback waits while it is dragged. */
  readonly scrubStart = output<void>();
  readonly scrubEnd = output<void>();
  /** Something is held: the thumb, a handle, or a part that is being chosen. */
  readonly dragChange = output<boolean>();
  /** A key on the thumb, for the player to treat as it treats keys on the position. */
  readonly positionKey = output<KeyboardEvent>();

  readonly parts: readonly EdgeName[] = ['start', 'end'];
  private readonly trackRef = viewChild.required<ElementRef<HTMLElement>>('track');
  private drag: Drag | null = null;
  /** The moment under a mouse, or the one that is being dragged to. The sliders say it themselves. */
  readonly bubble = signal<{ readonly time: number; readonly text: string } | null>(null);

  readonly mark = computed(() => {
    const duration = this.duration();
    if (!this.showLoop() || !this.ready() || duration <= 0) return null;
    const { start, end } = this.range();
    return { left: (start / duration) * 100, width: ((end - start) / duration) * 100 };
  });

  percent(seconds: number): number {
    const duration = this.duration();
    return duration > 0 ? Math.min(100, Math.max(0, (seconds / duration) * 100)) : 0;
  }

  bounds(part: EdgeName): { min: number; max: number } {
    return loopEdgeBounds(this.range(), part, this.duration());
  }

  edge(part: EdgeName): number {
    return part === 'start' ? this.range().start : this.range().end;
  }

  edgeText(part: EdgeName): string {
    return `${part === 'start' ? 'Loop start' : 'Loop end'} ${formatExactTime(this.edge(part))}`;
  }

  // --- Pointer ---

  down(event: PointerEvent, pressed: DragKind): void {
    // Choosing a new part is for the options: without them the empty track only moves the position.
    // The handles of a part that is there stay in reach.
    const kind: DragKind = pressed === 'track' && !this.selecting() ? 'inside' : pressed;
    // A second finger or button does not take over a drag that is going on. A press that takes
    // nothing goes on to the player, which has to know that it began here and not on the picture.
    if (this.drag || event.isPrimary === false) return;
    if (!this.ready() || (event.button ?? 0) !== 0) return;
    // The child that took it is the one that counts, not the timeline around it.
    if (kind !== 'track') event.stopPropagation();
    try {
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    } catch {
      // The pointer is gone already; the drag then ends with its own events.
    }
    this.drag = {
      kind,
      pointerId: event.pointerId,
      startX: event.clientX,
      anchor: this.timeAt(event.clientX),
      moved: false,
    };
    // Nothing to select or scroll while dragging.
    event.preventDefault();
    this.dragChange.emit(true);
    this.point(kind === 'start' || kind === 'end' ? this.edge(kind) : this.drag.anchor, kind);
    if (kind === 'scrub' || kind === 'inside') this.scrubStart.emit();
    if (kind !== 'track' && kind !== 'inside') (event.currentTarget as HTMLElement).focus?.();
  }

  move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag && event.pointerType === 'mouse') this.point(this.timeAt(event.clientX));
    if (!drag || drag.pointerId !== event.pointerId) return;
    // A mouse button let go outside the window never sends its pointerup.
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      this.cancel(event);
      return;
    }
    const time = this.timeAt(event.clientX);
    switch (drag.kind) {
      case 'scrub':
        drag.moved = true;
        this.point(time);
        this.seek.emit(time);
        break;
      case 'track':
        if (!drag.moved && Math.abs(event.clientX - drag.startX) < TAP_PIXELS) return;
        this.point(time, 'track');
        this.change(drag, loopBetween(drag.anchor, time, this.duration()), time);
        break;
      case 'inside':
        // A jitter of a tap is no scrub.
        if (!drag.moved && Math.abs(event.clientX - drag.startX) < TAP_PIXELS) return;
        drag.moved = true;
        this.point(time);
        this.seek.emit(time);
        break;
      default: {
        const next = dragLoopEdge(this.range(), drag.kind, time, this.duration());
        const edge = drag.kind === 'end' ? next.end : next.start;
        this.point(edge, drag.kind);
        this.change(drag, next, edge);
      }
    }
  }

  up(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    this.drag = null;
    this.dragChange.emit(false);
    // A mouse is still there; a finger is gone.
    if (event.pointerType === 'mouse') this.point(this.timeAt(event.clientX));
    else this.bubble.set(null);
    // A tap, on the part too, is a tap on the timeline: it goes there.
    if ((drag.kind === 'track' || drag.kind === 'inside') && !drag.moved)
      this.seek.emit(drag.anchor);
    else if (drag.moved && !this.scrubs(drag)) this.rangeDone.emit('pointer');
    if (this.scrubs(drag)) this.scrubEnd.emit();
  }

  cancel(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    this.drag = null;
    this.dragChange.emit(false);
    this.bubble.set(null);
    if (drag.moved && !this.scrubs(drag)) this.rangeDone.emit('pointer');
    if (this.scrubs(drag)) this.scrubEnd.emit();
  }

  /** The mouse goes elsewhere. */
  leave(): void {
    if (!this.drag) this.bubble.set(null);
  }

  /** The thumb and a press on the part move the position, and never the part. */
  private scrubs(drag: Drag): boolean {
    return drag.kind === 'scrub' || drag.kind === 'inside';
  }

  // --- Keys ---

  /**
   * Like a slider: the arrows move an edge by a tenth of a second, with Shift by a second, Page
   * Up and Down by ten, Home and End to the nearest and the farthest it can go.
   */
  edgeKey(event: KeyboardEvent, part: EdgeName): void {
    // Alt+Arrow is the browser's Back, Ctrl and Cmd are its own: not for the handle.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? HANDLE_LONG_STEP_SECONDS : HANDLE_STEP_SECONDS;
    const bounds = this.bounds(part);
    const edge = this.edge(part);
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
    const range = this.range();
    const next = dragLoopEdge(range, part, target, this.duration());
    if (next.start === range.start && next.end === range.end) return;
    this.rangeChange.emit({ range: next, frameAt: part === 'end' ? next.end : next.start });
    this.rangeDone.emit('key');
  }

  // --- Inside ---

  /** Shows a moment over the track: an edge of the part as exactly as its handle says it. */
  private point(time: number, kind: DragKind = 'scrub'): void {
    if (!this.ready()) return;
    const exact = kind === 'start' || kind === 'end' || kind === 'track';
    this.bubble.set({ time, text: exact ? formatExactTime(time) : formatTime(time) });
  }

  private change(drag: Drag, next: LoopRange, frameAt: number): void {
    const range = this.range();
    if (next.start === range.start && next.end === range.end) return;
    drag.moved = true;
    this.rangeChange.emit({ range: next, frameAt });
  }

  /** The second under a pointer, also when it is beside the track. */
  private timeAt(clientX: number): number {
    const rect = this.trackRef().nativeElement.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const fraction = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return fraction * this.duration();
  }
}
