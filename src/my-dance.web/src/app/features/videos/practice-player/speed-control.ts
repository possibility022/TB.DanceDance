import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import {
  MAX_PLAYBACK_RATE,
  MIN_PLAYBACK_RATE,
  NORMAL_PLAYBACK_RATE,
  PLAYBACK_RATE_PRESETS,
  clampRate,
  rateLabel,
  stepRate,
} from '../../../shared/playback/playback-rate';
import { ToolButton } from '../../../shared/ui/tool-button/tool-button';
import { PLAYER_SHORTCUTS } from './player-shortcuts';

let nextId = 0;

/** Slower, faster, a list of common speeds, and back to normal. */
@Component({
  selector: 'app-speed-control',
  imports: [ToolButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'group', '[attr.aria-labelledby]': 'id' },
  template: `
    <span class="is-sr-only" [id]="id">Speed</span>
    <div class="readout">
      <app-tool-button
        icon="remove"
        label="Slower"
        [shortcut]="shortcuts.slower"
        [unavailable]="rate() <= min"
        (pressed)="step(-1)"
      />
      <output class="value" aria-live="polite">{{ label(rate()) }}</output>
      <app-tool-button
        icon="add"
        label="Faster"
        [shortcut]="shortcuts.faster"
        [unavailable]="rate() >= max"
        (pressed)="step(1)"
      />
    </div>
    <div class="presets" role="group" aria-label="Common speeds">
      @for (option of presets; track option) {
        <button
          type="button"
          class="button is-small"
          [attr.aria-label]="'Speed ' + label(option)"
          [attr.aria-pressed]="option === rate()"
          (click)="choose(option)"
        >
          {{ label(option) }}
        </button>
      }
    </div>
    <button
      type="button"
      class="button is-small is-text reset"
      aria-label="Reset speed"
      [title]="'Normal speed (' + shortcuts.normal + ')'"
      [attr.aria-disabled]="isNormal() ? 'true' : null"
      (click)="reset()"
    >
      Reset
    </button>
  `,
  styles: `
    :host {
      display: block;
    }
    .readout {
      display: flex;
      align-items: center;
      justify-content: space-between;
      max-width: 14rem;
    }
    .value {
      font-size: 1.75rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .presets {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      margin: 0.5rem 0 0.25rem;
    }
    .presets .button[aria-pressed='true'] {
      background: var(--bulma-link-light);
      color: var(--bulma-link-dark);
      border-color: var(--bulma-link);
    }
    .reset:focus-visible {
      outline: 2px solid var(--bulma-link);
      outline-offset: -2px;
    }
    .reset[aria-disabled] {
      opacity: 0.45;
      cursor: default;
    }
    @media (pointer: coarse) {
      .presets .button,
      .reset {
        height: 2.75rem;
        min-width: 2.75rem;
      }
    }
  `,
})
export class SpeedControl {
  readonly rate = input.required<number>();
  readonly rateChange = output<number>();

  readonly id = `speed-control-${nextId++}`;
  readonly shortcuts = PLAYER_SHORTCUTS;
  readonly min = MIN_PLAYBACK_RATE;
  readonly max = MAX_PLAYBACK_RATE;
  readonly label = rateLabel;
  readonly isNormal = computed(() => this.rate() === NORMAL_PLAYBACK_RATE);
  /** The common speeds; a speed between them is shown in the readout only. */
  readonly presets = PLAYBACK_RATE_PRESETS;

  step(direction: -1 | 1): void {
    const next = stepRate(this.rate(), direction);
    if (next !== this.rate()) this.rateChange.emit(next);
  }

  choose(value: number): void {
    const rate = clampRate(value);
    if (rate !== null && rate !== this.rate()) this.rateChange.emit(rate);
  }

  reset(): void {
    if (!this.isNormal()) this.rateChange.emit(NORMAL_PLAYBACK_RATE);
  }
}
