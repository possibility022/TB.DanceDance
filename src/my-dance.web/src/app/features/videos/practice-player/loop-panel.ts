import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { LOOP_PAUSE_CHOICES, LoopRange } from '../../../shared/playback/practice-loop';
import { TimeField } from '../../../shared/ui/time-field/time-field';
import { PLAYER_SHORTCUTS } from './player-shortcuts';

let nextId = 0;

/** Which part repeats: on or off, where it starts and ends, and the pause between repeats. */
@Component({
  selector: 'app-loop-panel',
  imports: [TimeField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset [disabled]="!available()">
      <legend class="is-sr-only">Practice loop</legend>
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
            <app-time-field
              [label]="part === 'start' ? 'Loop start' : 'Loop end'"
              [showButton]="false"
              [value]="part === 'start' ? range().start : range().end"
              (changed)="part === 'start' ? startChange.emit($event) : endChange.emit($event)"
            />
            <div
              class="nudges"
              role="group"
              [attr.aria-label]="part === 'start' ? 'Move the loop start' : 'Move the loop end'"
            >
              @for (step of nudges; track step.seconds) {
                <button
                  type="button"
                  class="button is-small"
                  [attr.aria-label]="(part === 'start' ? 'Loop start ' : 'Loop end ') + step.words"
                  (click)="nudge.emit({ part, seconds: step.seconds })"
                >
                  {{ step.text }}
                </button>
              }
            </div>
          </div>
        }
        <div class="pause">
          <label [for]="id + '-pause'">Pause between repeats</label>
          <div class="select is-small">
            <select [id]="id + '-pause'" (change)="choosePause($any($event.target).value)">
              @for (seconds of pauseChoices; track seconds) {
                <option [value]="seconds" [selected]="seconds === pauseSeconds()">
                  {{ seconds === 0 ? 'No pause' : seconds + ' s' }}
                </option>
              }
            </select>
          </div>
        </div>
      </div>
    </fieldset>
  `,
  styles: `
    :host {
      display: block;
    }
    fieldset {
      min-width: 0;
    }
    fieldset:disabled {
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
    .shortcut {
      font-weight: normal;
      font-size: 0.8125rem;
      color: var(--bulma-text);
    }
    .summary {
      margin: 0.15rem 0 0.5rem;
      font-size: 0.8125rem;
      color: var(--bulma-text);
    }
    .times {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 12rem));
      gap: 0.75rem;
    }
    .nudges {
      display: flex;
      gap: 0.25rem;
    }
    .nudges .button {
      flex: 1;
      padding-inline: 0.25rem;
      font-variant-numeric: tabular-nums;
    }
    @media (pointer: coarse) {
      .nudges .button {
        height: 2.75rem;
      }
    }
    .pause label {
      display: block;
      margin-bottom: 0.25rem;
      font-size: 0.8125rem;
    }
    @media (pointer: coarse) {
      .pause .select.is-small select {
        height: 2.5rem;
        font-size: 1rem;
      }
    }
    @media (max-width: 599px) {
      .times {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (max-width: 359px) {
      .times {
        grid-template-columns: minmax(0, 1fr);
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
  readonly startChange = output<number>();
  readonly endChange = output<number>();
  /** An edge moved by a little: a nudge button. */
  readonly nudge = output<{ part: 'start' | 'end'; seconds: number }>();
  readonly pauseChange = output<number>();

  readonly parts = ['start', 'end'] as const;
  readonly nudges = [
    { seconds: -1, text: '−1 s', words: '1 second earlier' },
    { seconds: -0.1, text: '−0.1', words: '0.1 second earlier' },
    { seconds: 0.1, text: '+0.1', words: '0.1 second later' },
    { seconds: 1, text: '+1 s', words: '1 second later' },
  ] as const;

  readonly id = `loop-panel-${nextId++}`;
  readonly shortcuts = PLAYER_SHORTCUTS;
  readonly pauseChoices = LOOP_PAUSE_CHOICES;
  readonly summary = computed(() => {
    const { start, end } = this.range();
    const length = `${(Math.round((end - start) * 10) / 10).toFixed(1)} s`;
    const pause = this.pauseSeconds();
    const between = pause > 0 ? `, with ${pause} s to get ready between repeats` : '';
    return this.enabled()
      ? `Repeats ${length} over and over${between}.`
      : `Off. Turn it on to repeat ${length} over and over${between}.`;
  });

  choosePause(value: string): void {
    this.pauseChange.emit(Number(value));
  }
}
