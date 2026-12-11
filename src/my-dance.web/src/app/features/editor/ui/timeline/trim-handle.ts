import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
} from '@angular/core';

import { Clip, MIN_CLIP_SECONDS, ProjectSource } from '../../model/project';
import { clipDuration, formatTime, frameDuration } from '../../model/timeline';
import { EditorSession } from '../editor-session';
import { formatExactTime } from '../shared/time-text';
import { TimelineView } from './timeline-view';

interface Drag {
  readonly pointerId: number;
  readonly startX: number;
  readonly startTime: number;
}

/** One edge of the selected clip. */
@Component({
  selector: 'app-trim-handle',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'slider',
    tabindex: '0',
    '[class]': 'edge()',
    '[class.is-dragged]': 'dragged()',
    '[attr.aria-label]': 'label()',
    '[attr.aria-valuemin]': 'round(limits().min)',
    '[attr.aria-valuemax]': 'round(limits().max)',
    '[attr.aria-valuenow]': 'round(time())',
    '[attr.aria-valuetext]': 'formatExactTime(time())',
    '[title]': 'edge() === "in" ? "Drag to change the start" : "Drag to change the end"',
    '(pointerdown)': 'start($event)',
    '(pointermove)': 'move($event)',
    '(lostpointercapture)': 'finish()',
    '(pointercancel)': 'cancel()',
    '(keydown)': 'onKeydown($event)',
    '(keyup)': 'session.endGroup()',
    '(blur)': 'session.player.showSourceMoment(null)',
  },
  template: `
    <span class="bar"></span>
    @if (dragged()) {
      <span class="length">{{ length() }}</span>
    }
  `,
  styleUrl: './trim-handle.scss',
})
export class TrimHandle {
  readonly clip = input.required<Clip>();
  readonly source = input.required<ProjectSource>();
  readonly edge = input.required<'in' | 'out'>();
  /** Counted from 1. */
  readonly place = input.required<number>();

  readonly session = inject(EditorSession);
  private readonly view = inject(TimelineView);
  private drag: Drag | null = null;

  readonly dragged = computed(() => this.session.activeDrag() === this.cancelable);
  readonly time = computed(() => this.clip()[this.edge()]);
  readonly limits = computed(() =>
    this.edge() === 'in'
      ? { min: 0, max: this.clip().out - MIN_CLIP_SECONDS }
      : { min: this.clip().in + MIN_CLIP_SECONDS, max: this.source().duration },
  );
  readonly label = computed(
    () => `${this.edge() === 'in' ? 'Start' : 'End'} of clip ${this.place()}`,
  );
  readonly length = computed(() => formatTime(clipDuration(this.clip())));
  readonly formatExactTime = formatExactTime;

  private readonly cancelable = { cancel: () => this.cancel() };
  private readonly group = 'trim';

  constructor() {
    inject(DestroyRef).onDestroy(() => this.finish());
  }

  start(event: PointerEvent): void {
    if (event.button !== 0 || this.drag) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(event.pointerId);
    this.drag = { pointerId: event.pointerId, startX: event.clientX, startTime: this.time() };
    this.session.player.pause();
    this.session.endGroup();
    this.session.activeDrag.set(this.cancelable);
    this.view.holdScale();
    this.showEdge();
  }

  move(event: PointerEvent): void {
    if (!this.drag || event.pointerId !== this.drag.pointerId) return;
    const { startX, startTime } = this.drag;
    const { speed } = this.clip();
    const moved = ((event.clientX - startX) / this.view.scale()) * speed;
    const time = this.trimTo(startTime + moved);
    if (this.edge() === 'in') {
      this.view.shift.set(((time - startTime) / speed) * this.view.scale());
    }
  }

  finish(): void {
    if (!this.drag) return;
    this.drag = null;
    this.session.endGroup();
    this.session.activeDrag.set(null);
    this.session.player.showSourceMoment(null);
    this.view.releaseScale();
  }

  cancel(): void {
    if (!this.drag) return;
    const changed = this.time() !== this.drag.startTime;
    this.finish();
    if (changed) this.session.undo();
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey || this.drag) return;
    const time = this.timeForKey(event);
    if (time === null) return;
    event.preventDefault();
    this.session.player.pause();
    this.trimTo(time);
    this.session.player.showSourceMoment({ clipId: this.clip().id, sourceTime: this.time() });
  }

  round(seconds: number): number {
    return Math.round(seconds * 100) / 100;
  }

  private timeForKey(event: KeyboardEvent): number | null {
    const { speed } = this.clip();
    const frame = frameDuration(this.session.project().output) * speed;
    const step = event.shiftKey ? speed : frame;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        return this.time() - step;
      case 'ArrowRight':
      case 'ArrowUp':
        return this.time() + step;
      case 'PageDown':
        return this.time() - speed;
      case 'PageUp':
        return this.time() + speed;
      case 'Home':
        return this.limits().min;
      case 'End':
        return this.limits().max;
      default:
        return null;
    }
  }

  /** Returns where the edge really went. */
  private trimTo(time: number): number {
    const { id } = this.clip();
    this.session.trimClip(id, { [this.edge()]: time }, this.group);
    this.showEdge();
    return this.currentTime();
  }

  private showEdge(): void {
    const clipId = this.clip().id;
    this.session.player.showSourceMoment({ clipId, sourceTime: this.currentTime() });
  }

  /** From the project, because the input follows only at the next render. */
  private currentTime(): number {
    const clip = this.session.project().clips.find((c) => c.id === this.clip().id);
    return (clip ?? this.clip())[this.edge()];
  }
}
