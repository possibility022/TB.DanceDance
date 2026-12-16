import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';

import { Clip, ProjectSource } from '../../model/project';
import { clipDuration, formatTime } from '../../model/timeline';
import { EditorSession } from '../editor-session';
import { TimeField } from '../../../../shared/ui/time-field/time-field';
import { PanelSection } from './panel-section';

@Component({
  selector: 'app-trim-section',
  imports: [PanelSection, TimeField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-panel-section heading="Trim" [note]="formatTime(length())" [initiallyOpen]="true">
      <div class="fields">
        <app-time-field
          label="Start"
          [value]="clip().in"
          [playheadUsable]="playhead() !== null"
          (changed)="session.trimClip(clip().id, { in: $event })"
          (atPlayhead)="toPlayhead('in')"
        />
        <app-time-field
          label="End"
          [value]="clip().out"
          [playheadUsable]="playhead() !== null"
          (changed)="session.trimClip(clip().id, { out: $event })"
          (atPlayhead)="toPlayhead('out')"
        />
      </div>
      <p class="hint">Times in the recording, which is {{ formatTime(source().duration) }} long.</p>
    </app-panel-section>
  `,
  styles: `
    .fields {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.75rem;
    }
    .hint {
      font-size: 0.8125rem;
    }
  `,
})
export class TrimSection {
  readonly clip = input.required<Clip>();
  readonly source = input.required<ProjectSource>();
  readonly session = inject(EditorSession);

  readonly playhead = this.session.playheadInSelected;
  readonly formatTime = formatTime;

  length(): number {
    return clipDuration(this.clip());
  }

  toPlayhead(edge: 'in' | 'out'): void {
    const time = this.playhead();
    if (time === null) return;
    const start = this.session.selected()?.start ?? 0;
    this.session.trimClip(this.clip().id, { [edge]: time });
    // The clip now starts with what was under the playhead, so follow the picture.
    if (edge === 'in') this.session.seek(start);
  }
}
