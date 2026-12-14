import { Injectable, computed, inject, signal } from '@angular/core';

import { EditorSession } from '../editor-session';
import { dropIndex, dropMarker } from './timeline-math';
import { TimelineView } from './timeline-view';

const MOUSE_DISTANCE = 6;
/** A finger that moves earlier than this wants to scroll. */
const LONG_PRESS_MS = 350;
const TOUCH_DISTANCE = 10;
const EDGE_ZONE = 40;
const EDGE_SPEED = 10;

interface Press {
  readonly clipId: string;
  readonly pointerId: number;
  readonly element: HTMLElement;
  readonly startX: number;
  readonly startY: number;
  readonly startScroll: number;
  x: number;
}

/** Dragging a clip to another place. */
@Injectable()
export class ClipReorder {
  private readonly session = inject(EditorSession);
  private readonly view = inject(TimelineView);

  private press: Press | null = null;
  private longPress: ReturnType<typeof setTimeout> | undefined;
  private edgeScroll: ReturnType<typeof setInterval> | undefined;
  private skipClick = false;

  private readonly dragged = signal<{ clipId: string; offset: number; time: number } | null>(null);
  readonly clipId = computed(() => this.dragged()?.clipId ?? null);
  /** How far the clip is from its place, in pixels. */
  readonly offset = computed(() => this.dragged()?.offset ?? 0);

  private readonly target = computed(() => {
    const dragged = this.dragged();
    const entries = this.session.entries();
    const entry = entries.find((e) => e.clip.id === dragged?.clipId);
    if (!dragged || !entry) return null;
    const index = dropIndex(entries, entry.index, dragged.time);
    return { index, marker: dropMarker(entries, entry.index, index) };
  });
  /** Timeline seconds. Null when letting go would change nothing. */
  readonly marker = computed(() => this.target()?.marker ?? null);

  onPointerDown(event: PointerEvent, clipId: string): void {
    if (!event.isPrimary) return;
    this.stop();
    this.skipClick = false;
    if (event.button !== 0 || this.session.entries().length < 2) return;
    const element = event.currentTarget as HTMLElement;
    // Otherwise a release outside the clip is never seen, and the next hover would lift it.
    if (event.pointerType === 'mouse') element.setPointerCapture(event.pointerId);
    this.press = {
      clipId,
      pointerId: event.pointerId,
      element,
      startX: event.clientX,
      startY: event.clientY,
      startScroll: this.view.scrollLeft(),
      x: event.clientX,
    };
    if (event.pointerType === 'touch') {
      this.longPress = setTimeout(() => this.lift(), LONG_PRESS_MS);
    }
  }

  onPointerMove(event: PointerEvent): void {
    const press = this.press;
    if (press?.pointerId !== event.pointerId) return;
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      this.stop();
      return;
    }
    press.x = event.clientX;
    if (!this.dragged()) {
      const distance = Math.hypot(event.clientX - press.startX, event.clientY - press.startY);
      if (event.pointerType === 'touch') {
        if (distance > TOUCH_DISTANCE) this.stop();
        return;
      }
      if (distance < MOUSE_DISTANCE) return;
      this.lift();
    }
    this.follow();
  }

  onPointerUp(): void {
    const target = this.target();
    const clipId = this.clipId();
    this.stop();
    if (clipId && target) this.session.moveTo(clipId, target.index);
  }

  stop(): void {
    clearTimeout(this.longPress);
    clearInterval(this.edgeScroll);
    this.press = null;
    if (!this.dragged()) return;
    this.dragged.set(null);
    this.session.activeDrag.set(null);
  }

  /** The browser sends a click after a drag as well. */
  takeClick(): boolean {
    const isRealClick = !this.skipClick;
    this.skipClick = false;
    return isRealClick;
  }

  isDragging(): boolean {
    return this.dragged() !== null;
  }

  private lift(): void {
    const press = this.press;
    if (!press) return;
    press.element.setPointerCapture(press.pointerId);
    this.skipClick = true;
    this.session.select(press.clipId);
    this.session.activeDrag.set({ cancel: () => this.stop() });
    this.follow();
    this.edgeScroll = setInterval(() => this.scrollAtEdge(), 16);
  }

  private follow(): void {
    if (!this.press) return;
    const { clipId, x, startX, startScroll } = this.press;
    const offset = x - startX + this.view.scrollLeft() - startScroll;
    this.dragged.set({ clipId, offset, time: this.view.timeAt(x) });
  }

  private scrollAtEdge(): void {
    if (!this.press) return;
    const x = this.view.positionInView(this.press.x);
    const direction = x < EDGE_ZONE ? -1 : x > this.view.viewportWidth() - EDGE_ZONE ? 1 : 0;
    if (direction === 0) return;
    this.view.scrollBy(direction * EDGE_SPEED);
    this.follow();
  }
}
