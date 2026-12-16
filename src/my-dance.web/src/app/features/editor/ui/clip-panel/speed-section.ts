import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { PLAYBACK_RATE_PRESETS, rateLabel } from '../../../../shared/playback/playback-rate';
import { Clip, MAX_SPEED, MIN_SPEED } from '../../model/project';
import { EditorSession } from '../editor-session';
import { Choice } from '../shared/choice';
import { speedLabel } from '../timeline/clip-summary';
import { PanelSection } from './panel-section';

const PRESETS = PLAYBACK_RATE_PRESETS.map((value) => ({ value, label: rateLabel(value) }));

@Component({
  selector: 'app-speed-section',
  imports: [Choice, PanelSection],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-panel-section heading="Speed" [note]="label()" [initiallyOpen]="true">
      <app-choice
        legend="Speed"
        [legendHidden]="true"
        [options]="presets"
        [value]="clip().speed"
        (chosen)="set($event)"
      />
      <div class="exact">
        <label for="editor-speed">Exact speed</label>
        <input
          #field
          id="editor-speed"
          class="input is-small"
          type="number"
          inputmode="decimal"
          step="0.05"
          [min]="min"
          [max]="max"
          [value]="rounded()"
          (change)="set(field.valueAsNumber); field.value = '' + rounded()"
        />
      </div>
      <p class="hint">The music keeps its pitch.</p>
    </app-panel-section>
  `,
  styles: `
    .exact {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 0.8125rem;
    }
    .input {
      width: 5.5rem;
    }
    .hint {
      font-size: 0.8125rem;
    }
    @media (pointer: coarse) {
      .input {
        height: 2.5rem;
        font-size: 1rem;
      }
    }
  `,
})
export class SpeedSection {
  readonly clip = input.required<Clip>();
  private readonly session = inject(EditorSession);

  readonly presets = PRESETS;
  readonly min = MIN_SPEED;
  readonly max = MAX_SPEED;
  readonly label = computed(() => speedLabel(this.clip().speed));

  set(speed: number): void {
    this.session.updateClip(this.clip().id, { speed });
  }

  rounded(): number {
    const { id, speed } = this.clip();
    const current = this.session.project().clips.find((clip) => clip.id === id)?.speed ?? speed;
    return Math.round(current * 100) / 100;
  }
}
