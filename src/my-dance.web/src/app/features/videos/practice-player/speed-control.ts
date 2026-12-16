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
    <app-tool-button
      icon="remove"
      label="Slower"
      [shortcut]="shortcuts.slower"
      [unavailable]="rate() <= min"
      (pressed)="step(-1)"
    />
    <div class="select is-small">
      <select aria-label="Speed" (change)="choose($any($event.target).value)">
        @for (option of options(); track option) {
          <option [value]="'' + option" [selected]="option === rate()">{{ label(option) }}</option>
        }
      </select>
    </div>
    <app-tool-button
      icon="add"
      label="Faster"
      [shortcut]="shortcuts.faster"
      [unavailable]="rate() >= max"
      (pressed)="step(1)"
    />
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
      display: inline-flex;
      align-items: center;
      gap: 0.15rem;
    }
    .reset:focus-visible {
      outline: 2px solid var(--bulma-link);
      outline-offset: -2px;
    }
    .reset[aria-disabled] {
      opacity: 0.45;
      cursor: default;
    }
    select {
      font-variant-numeric: tabular-nums;
    }
    @media (pointer: coarse) {
      .select.is-small select {
        height: 2.75rem;
        font-size: 1rem;
      }
      .reset {
        height: 2.75rem;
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
  /** The common speeds, and the current one when it is between them. */
  readonly options = computed(() => {
    const rate = this.rate();
    return PLAYBACK_RATE_PRESETS.includes(rate)
      ? PLAYBACK_RATE_PRESETS
      : [...PLAYBACK_RATE_PRESETS, rate].sort((a, b) => a - b);
  });

  step(direction: -1 | 1): void {
    const next = stepRate(this.rate(), direction);
    if (next !== this.rate()) this.rateChange.emit(next);
  }

  choose(value: string): void {
    const rate = clampRate(Number(value));
    if (rate !== null && rate !== this.rate()) this.rateChange.emit(rate);
  }

  reset(): void {
    if (!this.isNormal()) this.rateChange.emit(NORMAL_PLAYBACK_RATE);
  }
}
