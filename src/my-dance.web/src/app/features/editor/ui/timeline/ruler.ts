import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { formatTime } from '../../model/timeline';
import { EditorSession } from '../editor-session';
import { rulerStep } from './timeline-math';
import { TimelineView } from './timeline-view';

/** Time marks. Pressing or dragging here moves the playhead; the keyboard uses the playhead itself. */
@Component({
  selector: 'app-ruler',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '(pointerdown)': 'start($event)',
    '(pointermove)': 'move($event)',
    '(lostpointercapture)': 'scrubbing = false',
  },
  template: `
    @for (mark of marks(); track mark.key) {
      <span class="mark" [style.left.px]="mark.left" [style.width.px]="markWidth()">{{
        mark.label
      }}</span>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      height: 1.75rem;
      cursor: pointer;
      touch-action: none;
      user-select: none;
    }
    .mark {
      position: absolute;
      inset-block: 0;
      padding: 0.15rem 0 0 0.3rem;
      border-left: 1px solid var(--bulma-border);
      /* The four small marks in between. */
      background: repeating-linear-gradient(
          to right,
          var(--bulma-border) 0 1px,
          transparent 1px 20%
        )
        left bottom / 100% 5px no-repeat;
      color: var(--bulma-text);
      font-size: 0.6875rem;
      font-variant-numeric: tabular-nums;
      line-height: 1.2;
      white-space: nowrap;
    }
    @media (pointer: coarse) {
      :host {
        height: 2.25rem;
      }
    }
  `,
})
export class Ruler {
  private readonly session = inject(EditorSession);
  private readonly view = inject(TimelineView);
  scrubbing = false;

  private readonly step = computed(() => rulerStep(this.view.scale()));
  readonly markWidth = computed(() => this.step() * this.view.scale());

  readonly marks = computed(() => {
    const step = this.step();
    const width = this.markWidth();
    const { from, to } = this.view.window();
    const end = Math.min(to, Math.max(this.view.viewportWidth(), this.view.width()));
    const marks = [];
    for (let key = Math.max(0, Math.floor(from / width)); key * width < end; key++) {
      const time = formatTime(key * step);
      marks.push({ key, left: key * width, label: step < 1 ? time : time.slice(0, -2) });
    }
    return marks;
  });

  start(event: PointerEvent): void {
    if (event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.scrubbing = true;
    this.session.player.pause();
    this.session.seek(this.view.timeAt(event.clientX));
  }

  move(event: PointerEvent): void {
    if (this.scrubbing) this.session.seek(this.view.timeAt(event.clientX));
  }
}
