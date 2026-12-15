import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { LoopRange } from '../../../shared/playback/practice-loop';
import { TimeField } from '../../../shared/ui/time-field/time-field';
import { PLAYER_SHORTCUTS } from './player-shortcuts';

let nextId = 0;

/** Which part repeats: on or off, and where it starts and ends. */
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
        <app-time-field
          label="Loop start"
          [buttonLabel]="'Start at current time (' + shortcuts.loopStart + ')'"
          [value]="range().start"
          [playheadUsable]="available()"
          (changed)="startChange.emit($event)"
          (atPlayhead)="markStart.emit()"
        />
        <app-time-field
          label="Loop end"
          [buttonLabel]="'End at current time (' + shortcuts.loopEnd + ')'"
          [value]="range().end"
          [playheadUsable]="available()"
          (changed)="endChange.emit($event)"
          (atPlayhead)="markEnd.emit()"
        />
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
      grid-template-columns: repeat(2, minmax(0, 12rem));
      gap: 0.75rem;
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
  readonly enabledChange = output<boolean>();
  readonly startChange = output<number>();
  readonly endChange = output<number>();
  readonly markStart = output<void>();
  readonly markEnd = output<void>();

  readonly id = `loop-panel-${nextId++}`;
  readonly shortcuts = PLAYER_SHORTCUTS;
  readonly summary = computed(() => {
    const { start, end } = this.range();
    const length = `${(Math.round((end - start) * 10) / 10).toFixed(1)} s`;
    return this.enabled()
      ? `Repeats ${length} over and over.`
      : `Off. Turn it on to repeat ${length} over and over.`;
  });
}
