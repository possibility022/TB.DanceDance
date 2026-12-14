import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { Clip, ProjectSource } from '../../model/project';
import { EditorSession } from '../editor-session';
import { SliderField } from '../shared/slider-field';
import { SwitchField } from '../shared/switch-field';
import { PanelSection } from './panel-section';

@Component({
  selector: 'app-sound-section',
  imports: [PanelSection, SliderField, SwitchField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-panel-section heading="Sound" [note]="note()">
      @if (source().hasAudio) {
        <app-slider-field
          label="Volume"
          [min]="0"
          [max]="100"
          [step]="1"
          [value]="percent()"
          [text]="percent() + ' %'"
          [disabled]="clip().muted"
          (moved)="session.updateClip(clip().id, { volume: $event / 100 }, 'volume')"
          (released)="session.endGroup()"
        />
        <app-switch-field
          label="Mute"
          [value]="clip().muted"
          (changed)="session.updateClip(clip().id, { muted: $event })"
        />
      } @else {
        <p class="is-size-7">This recording has no sound.</p>
      }
    </app-panel-section>
  `,
})
export class SoundSection {
  readonly clip = input.required<Clip>();
  readonly source = input.required<ProjectSource>();
  readonly session = inject(EditorSession);

  readonly percent = computed(() => Math.round(this.clip().volume * 100));
  readonly note = computed(() => {
    if (!this.source().hasAudio) return 'None';
    return this.clip().muted ? 'Muted' : `${this.percent()} %`;
  });
}
