import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import {
  PLAYBACK_RATE_PRESETS,
  clampRate,
  rateLabel,
} from '../../../shared/playback/playback-rate';

let nextId = 0;

/** A row of common speeds, with the current one marked. */
@Component({
  selector: 'app-speed-control',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'group', '[attr.aria-labelledby]': 'id' },
  template: `
    <span class="name">
      <span [id]="id">Speed</span>
      @if (isCustom()) {
        <output class="custom">{{ label(rate()) }}</output>
      }
    </span>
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
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.875rem;
    }
    .name {
      display: flex;
      flex-direction: column;
      min-width: 3rem;
    }
    .custom {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .presets {
      display: flex;
      gap: 0.25rem;
      margin: 0;
      flex: 1;
    }
    .presets .button {
      flex: 1;
      min-width: 0;
      padding-inline: 0;
    }
    .presets .button[aria-pressed='true'] {
      background: var(--bulma-link-light);
      color: var(--bulma-link-dark);
      border-color: var(--bulma-link);
    }
    @media (pointer: coarse) {
      .presets .button {
        height: 2.5rem;
      }
    }
  `,
})
export class SpeedControl {
  readonly rate = input.required<number>();
  readonly rateChange = output<number>();

  readonly id = `speed-control-${nextId++}`;
  readonly label = rateLabel;
  /** A speed set with the keys can lie between the presets: then none is marked and it is shown by its name. */
  readonly isCustom = computed(() => !this.presets.includes(this.rate()));
  /** The common speeds. */
  readonly presets = PLAYBACK_RATE_PRESETS;

  choose(value: number): void {
    const rate = clampRate(value);
    if (rate !== null && rate !== this.rate()) this.rateChange.emit(rate);
  }
}
