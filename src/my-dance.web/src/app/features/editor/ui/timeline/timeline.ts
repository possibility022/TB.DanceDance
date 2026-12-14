import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';

import { TimelineEntry } from '../../model/timeline';
import { EditorSession } from '../editor-session';
import { ClipReorder } from './clip-reorder';
import { clipSummary } from './clip-summary';
import { Playhead } from './playhead';
import { Ruler } from './ruler';
import { TimelineClip } from './timeline-clip';
import { TimelineToolbar } from './timeline-toolbar';
import { TimelineView } from './timeline-view';
import { TrimHandle } from './trim-handle';

@Component({
  selector: 'app-timeline',
  imports: [Playhead, Ruler, TimelineClip, TimelineToolbar, TrimHandle],
  providers: [TimelineView, ClipReorder],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'region', 'aria-label': 'Timeline' },
  templateUrl: './timeline.html',
  styleUrl: './timeline.scss',
})
export class Timeline {
  readonly session = inject(EditorSession);
  readonly view = inject(TimelineView);
  readonly reorder = inject(ClipReorder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');

  readonly clips = computed(() => {
    const { sources } = this.session.project();
    const entries = this.session.entries();
    const scale = this.view.scale();
    const { from, to } = this.view.window();
    const selected = this.session.selected()?.clip.id;
    return entries.flatMap((entry) => {
      const source = sources.find((s) => s.id === entry.clip.sourceId);
      if (!source) return [];
      const left = entry.start * scale;
      const width = (entry.end - entry.start) * scale;
      return [
        {
          entry,
          source,
          left,
          width,
          selected: entry.clip.id === selected,
          summary: clipSummary(entry, entries.length, source.name),
          // Limited to the clip, so that a clip that only changes its place is not drawn again.
          from: Math.min(width, Math.max(0, from - left)),
          to: Math.min(width, Math.max(0, to - left)),
        },
      ];
    });
  });

  constructor() {
    afterNextRender(() => this.connect(this.scroller().nativeElement));
    this.followPlayhead();
    this.destroyRef.onDestroy(() => this.reorder.stop());
  }

  onClipClick(event: MouseEvent, entry: TimelineEntry): void {
    if (!this.reorder.takeClick()) return;
    this.session.select(entry.clip.id);
    // `detail` is 0 when the click comes from the keyboard.
    if (event.detail > 0) {
      const time = this.view.timeAt(event.clientX);
      this.session.seek(Math.min(entry.end, Math.max(entry.start, time)));
    } else {
      const time = this.session.player.time();
      if (time < entry.start || time >= entry.end) this.session.seek(entry.start);
    }
  }

  /** Pressing beside the clips shows the settings of the whole video. */
  onBackgroundClick(event: Event): void {
    if (event.target === event.currentTarget) this.session.select(null);
  }

  private connect(scroller: HTMLElement): void {
    this.view.connect(scroller);

    const resized = new ResizeObserver(() => this.view.viewportWidth.set(scroller.clientWidth));
    resized.observe(scroller);

    // Not in the template, because these two must be able to stop the browser's own scrolling.
    const onTouchMove = (event: TouchEvent) => {
      if (this.reorder.isDragging() && event.cancelable) event.preventDefault();
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      this.view.zoomBy(-event.deltaY * 0.002, event.clientX);
    };
    scroller.addEventListener('touchmove', onTouchMove, { passive: false });
    scroller.addEventListener('wheel', onWheel, { passive: false });

    this.destroyRef.onDestroy(() => {
      resized.disconnect();
      scroller.removeEventListener('touchmove', onTouchMove);
      scroller.removeEventListener('wheel', onWheel);
    });
  }

  private followPlayhead(): void {
    let last = 0;
    effect(() => {
      const time = this.session.player.time();
      untracked(() => {
        const wasVisible = this.view.isVisible(last);
        last = time;
        if (this.session.activeDrag()) return;
        const playing = this.session.player.playing();
        // Whoever scrolled away during playback wants to look at something else.
        if (!playing || wasVisible) this.view.reveal(time, playing);
      });
    });
  }
}
