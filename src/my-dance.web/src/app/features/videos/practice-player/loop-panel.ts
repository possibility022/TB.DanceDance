import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import {
  LoopRange,
  MAX_LOOP_PAUSE_SECONDS,
  clampPause,
} from '../../../shared/playback/practice-loop';
import { formatExactTime } from '../../../shared/playback/time-text';

let nextId = 0;

/** Which part repeats: on or off, where it starts and ends, and the pause between repeats. */
@Component({
  selector: 'app-loop-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset [disabled]="!available()">
      <legend class="is-sr-only">Practice loop</legend>
      <div class="switch-row">
        <span class="heading">Part</span>
        @if (chosen()) {
          <output class="length">Repeating {{ length() }}</output>
          <button
            type="button"
            class="button is-small is-text"
            aria-label="Clear loop"
            (click)="clear.emit()"
          >
            Clear
          </button>
        } @else {
          <span class="hint">Drag on the timeline</span>
        }
      </div>
      @for (part of parts; track part) {
        <div
          class="edge"
          role="group"
          [attr.aria-label]="part === 'start' ? 'Loop start' : 'Loop end'"
        >
          <span class="name">{{ part === 'start' ? 'Start' : 'End' }}</span>
          <output [id]="id + '-' + part">{{ time(part) }}</output>
          @for (step of nudges; track step.seconds) {
            <button
              type="button"
              class="button is-small"
              [attr.aria-label]="(part === 'start' ? 'Loop start ' : 'Loop end ') + step.text"
              (click)="nudge.emit({ part, seconds: step.seconds })"
            >
              {{ step.text }}
            </button>
          }
        </div>
      }
      <div class="edge" role="group" [attr.aria-labelledby]="id + '-pause'">
        <span class="name" [id]="id + '-pause'">Pause</span>
        <output class="pause-value">{{ pauseSeconds() }} s</output>
        <button
          type="button"
          class="button is-small"
          aria-label="Shorter pause"
          [attr.aria-disabled]="pauseSeconds() <= 0 ? 'true' : null"
          (click)="stepPause(-1)"
        >
          −1 s
        </button>
        <button
          type="button"
          class="button is-small"
          aria-label="Longer pause"
          [attr.aria-disabled]="pauseSeconds() >= maxPause ? 'true' : null"
          (click)="stepPause(1)"
        >
          +1 s
        </button>
      </div>
    </fieldset>
  `,
  styles: `
    :host {
      display: block;
    }
    fieldset {
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    fieldset:disabled {
      opacity: 0.6;
    }
    .heading {
      font-weight: 700;
    }
    .switch-row,
    .edge {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .switch-row {
      margin-bottom: 0.25rem;
      font-weight: 600;
    }
    .hint {
      margin-left: auto;
      font-weight: normal;
      font-size: 0.8125rem;
    }
    .length {
      margin-left: auto;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .edge {
      margin-top: 0.25rem;
      font-size: 0.875rem;
    }
    .name {
      min-width: 3rem;
    }
    .edge output {
      flex: 1;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .edge .button {
      min-width: 3.5rem;
      padding-inline: 0.25rem;
      font-variant-numeric: tabular-nums;
    }
    .edge .button[aria-disabled] {
      opacity: 0.45;
    }
    @media (pointer: coarse) {
      .edge .button {
        height: 2.5rem;
      }
    }
  `,
})
export class LoopPanel {
  readonly range = input.required<LoopRange>();
  /** False until the length of the recording is known. */
  readonly available = input(true);
  /** A part was chosen, so there is something to clear. */
  readonly chosen = input(false);
  readonly pauseSeconds = input(0);
  readonly clear = output<void>();
  /** An edge moved by a little: a nudge button. */
  readonly nudge = output<{ part: 'start' | 'end'; seconds: number }>();
  readonly pauseChange = output<number>();

  readonly parts = ['start', 'end'] as const;
  readonly length = computed(() => {
    const { start, end } = this.range();
    return `${(end - start).toFixed(2)} s`;
  });
  readonly nudges = [
    { seconds: -0.1, text: '−0.1 s' },
    { seconds: 0.1, text: '+0.1 s' },
  ] as const;

  readonly id = `loop-panel-${nextId++}`;
  readonly maxPause = MAX_LOOP_PAUSE_SECONDS;
  /** A moment of the part as the handles say it, to the hundredth. */
  time(part: 'start' | 'end'): string {
    const { start, end } = this.range();
    return formatExactTime(part === 'start' ? start : end);
  }

  /** One second more or less of pause, inside the limits. */
  stepPause(direction: -1 | 1): void {
    const next = clampPause(this.pauseSeconds() + direction);
    if (next !== this.pauseSeconds()) this.pauseChange.emit(next);
  }
}
