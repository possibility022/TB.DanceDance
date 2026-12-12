import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { formatTime } from '../../model/timeline';
import { EditorSession } from '../editor-session';
import { TimelineView } from './timeline-view';

/** Separate from the timeline because it changes with every frame that is played. */
@Component({
  selector: 'app-playhead',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'slider',
    tabindex: '0',
    'aria-label': 'Playhead',
    'aria-valuemin': '0',
    '[attr.aria-valuemax]': 'round(session.duration())',
    '[attr.aria-valuenow]': 'round(session.player.time())',
    '[attr.aria-valuetext]': 'text()',
    '[style.transform]': '"translateX(" + left() + "px)"',
    '(keydown)': 'onKeydown($event)',
  },
  template: `<span class="knob"></span>`,
  styles: `
    :host {
      position: absolute;
      inset: 0 auto 0 -1px;
      z-index: 3;
      width: 2px;
      background: var(--bulma-danger);
      pointer-events: none;
    }
    :host:focus {
      outline: none;
    }
    .knob {
      position: absolute;
      top: 0;
      left: -6px;
      width: 14px;
      height: 16px;
      border-radius: 3px 3px 7px 7px;
      background: var(--bulma-danger);
    }
    :host:focus-visible .knob {
      outline: 2px solid var(--bulma-link);
      outline-offset: 2px;
    }
  `,
})
export class Playhead {
  readonly session = inject(EditorSession);
  private readonly view = inject(TimelineView);

  readonly left = computed(() => this.session.player.time() * this.view.scale());
  readonly text = computed(() => formatTime(this.session.player.time()));

  /** Arrows, Home and End are the shortcuts of the whole page; these are only for a slider. */
  onKeydown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key) {
      case 'ArrowUp':
        this.session.stepFrames(1);
        break;
      case 'ArrowDown':
        this.session.stepFrames(-1);
        break;
      case 'PageUp':
        this.session.stepBy(1);
        break;
      case 'PageDown':
        this.session.stepBy(-1);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  round(seconds: number): number {
    return Math.round(seconds * 10) / 10;
  }
}
