import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { updateOutput } from '../../model/edits';
import { AspectRatio, OutputSettings } from '../../model/project';
import { EditorSession } from '../editor-session';
import { Choice, ChoiceOption } from '../shared/choice';

const ASPECTS: readonly ChoiceOption<AspectRatio>[] = [
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '1:1', label: '1:1' },
  { value: '4:3', label: '4:3' },
];
const ASPECT_HINTS: Record<AspectRatio, string> = {
  '16:9': 'Wide, for computers and televisions.',
  '9:16': 'Upright, for phones.',
  '1:1': 'Square.',
  '4:3': 'Nearly square, as on older screens.',
};

/** Settings of the whole video. */
@Component({
  selector: 'app-format-settings',
  imports: [Choice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div>
      <app-choice
        legend="Format"
        [options]="aspects"
        [value]="output().aspect"
        (chosen)="update({ aspect: $event })"
      />
      <p class="hint">{{ aspectHint() }} Areas without a picture stay black.</p>
    </div>
    <app-choice
      legend="Quality"
      [options]="qualities"
      [value]="output().quality"
      (chosen)="update({ quality: $event })"
    />
    <app-choice
      legend="Frames per second"
      [options]="rates"
      [value]="output().fps"
      (chosen)="update({ fps: $event })"
    />
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    .hint {
      margin-top: 0.35rem;
      font-size: 0.8125rem;
    }
  `,
})
export class FormatSettings {
  private readonly session = inject(EditorSession);

  readonly aspects = ASPECTS;
  readonly qualities: readonly ChoiceOption<OutputSettings['quality']>[] = [
    { value: 720, label: '720p' },
    { value: 1080, label: '1080p' },
  ];
  readonly rates: readonly ChoiceOption<OutputSettings['fps']>[] = [
    { value: 30, label: '30' },
    { value: 60, label: '60' },
  ];
  readonly output = computed(() => this.session.project().output);
  readonly aspectHint = computed(() => ASPECT_HINTS[this.output().aspect]);

  update(patch: Partial<OutputSettings>): void {
    this.session.apply(updateOutput(this.session.project(), patch));
  }
}
