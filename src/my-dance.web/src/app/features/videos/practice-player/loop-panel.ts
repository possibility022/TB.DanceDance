import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import {
  LoopRange,
  MAX_LOOP_PAUSE_SECONDS,
  clampPause,
} from '../../../shared/playback/practice-loop';
import { OptionCard } from './option-card';
import { formatExactTime } from '../../../shared/playback/time-text';
import { PLAYER_SHORTCUTS } from './player-shortcuts';

let nextId = 0;

/** Which part repeats: on or off, where it starts and ends, and the pause between repeats. */
@Component({
  selector: 'app-loop-panel',
  imports: [OptionCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset [disabled]="!available()">
      <legend class="is-sr-only">Practice loop</legend>
      <app-option-card title="Part">
        <div class="switch-row">
          <input
            type="checkbox"
            role="switch"
            [id]="id"
            [checked]="enabled()"
            [attr.aria-describedby]="id + '-summary'"
            (change)="enabledChange.emit($any($event.target).checked)"
          />
          <label [for]="id">Repeat a part</label>
          <span class="shortcut">({{ shortcuts.loop }})</span>
        </div>
        <p class="summary" [id]="id + '-summary'">{{ summary() }}</p>
        <div class="times">
          @for (part of parts; track part) {
            <div class="edge">
              <p class="readout">
                <span>{{ part === 'start' ? 'Start' : 'End' }}</span>
                <output [id]="id + '-' + part">{{ time(part) }}</output>
              </p>
              <div
                class="nudges"
                role="group"
                [attr.aria-label]="part === 'start' ? 'Move the loop start' : 'Move the loop end'"
                [attr.aria-describedby]="id + '-' + part"
              >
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
            </div>
          }
        </div>
        <p class="length">
          <span>Length</span>
          <output>{{ length() }}</output>
        </p>
      </app-option-card>
      <app-option-card title="Repeat">
        <p class="pause-label" [id]="id + '-pause'">Pause between repeats</p>
        <div class="stepper" role="group" [attr.aria-labelledby]="id + '-pause'">
          <button
            type="button"
            class="button"
            aria-label="Shorter pause"
            [attr.aria-disabled]="pauseSeconds() <= 0 ? 'true' : null"
            (click)="stepPause(-1)"
          >
            −
          </button>
          <output class="pause-value">{{ pauseSeconds() }} s</output>
          <button
            type="button"
            class="button"
            aria-label="Longer pause"
            [attr.aria-disabled]="pauseSeconds() >= maxPause ? 'true' : null"
            (click)="stepPause(1)"
          >
            +
          </button>
        </div>
      </app-option-card>
    </fieldset>
  `,
  styles: `
    :host {
      display: contents;
    }
    fieldset {
      display: contents;
    }
    fieldset:disabled app-option-card {
      opacity: 0.6;
    }
    .switch-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-weight: 600;
    }
    input[type='checkbox'] {
      width: 1.25rem;
      height: 1.25rem;
      margin: 0;
      accent-color: var(--bulma-link);
    }
    input[type='checkbox']:focus-visible {
      outline: 2px solid var(--bulma-link);
      outline-offset: 2px;
    }
    .shortcut,
    .summary {
      font-weight: normal;
      font-size: 0.8125rem;
    }
    .summary {
      margin: 0.15rem 0 0.5rem;
    }
    .times {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: 0.75rem;
    }
    .readout,
    .length {
      display: flex;
      justify-content: space-between;
      margin-bottom: 0.25rem;
      font-size: 0.875rem;
    }
    .readout output,
    .length output {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .length {
      margin: 0.5rem 0 0;
    }
    .nudges,
    .stepper {
      display: flex;
      gap: 0.25rem;
    }
    .nudges .button {
      flex: 1;
      padding-inline: 0.25rem;
      font-variant-numeric: tabular-nums;
    }
    .pause-label {
      margin-bottom: 0.25rem;
      font-size: 0.8125rem;
    }
    .stepper {
      align-items: center;
      justify-content: space-between;
      max-width: 14rem;
    }
    .stepper .button {
      width: 2.75rem;
      height: 2.75rem;
      font-size: 1.25rem;
    }
    .stepper .button[aria-disabled] {
      opacity: 0.45;
    }
    .pause-value {
      font-size: 1.75rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    @media (pointer: coarse) {
      .nudges .button {
        height: 2.75rem;
      }
    }
  `,
})
export class LoopPanel {
  readonly enabled = input.required<boolean>();
  readonly range = input.required<LoopRange>();
  /** False until the length of the recording is known. */
  readonly available = input(true);
  readonly pauseSeconds = input(0);
  readonly enabledChange = output<boolean>();
  /** An edge moved by a little: a nudge button. */
  readonly nudge = output<{ part: 'start' | 'end'; seconds: number }>();
  readonly pauseChange = output<number>();

  readonly parts = ['start', 'end'] as const;
  readonly length = computed(() => {
    const { start, end } = this.range();
    return `${(end - start).toFixed(2)} s`;
  });
  readonly nudges = [
    { seconds: -1, text: '−1 s' },
    { seconds: -0.1, text: '−0.1 s' },
    { seconds: 0.1, text: '+0.1 s' },
    { seconds: 1, text: '+1 s' },
  ] as const;

  readonly id = `loop-panel-${nextId++}`;
  readonly shortcuts = PLAYER_SHORTCUTS;
  readonly maxPause = MAX_LOOP_PAUSE_SECONDS;
  readonly summary = computed(() => {
    const { start, end } = this.range();
    const length = `${(end - start).toFixed(2)} s`;
    const pause = this.pauseSeconds();
    const between = pause > 0 ? `, with ${pause} s to get ready between repeats` : '';
    return this.enabled()
      ? `Repeats ${length} over and over${between}.`
      : `Off. Turn it on to repeat ${length} over and over${between}.`;
  });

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
