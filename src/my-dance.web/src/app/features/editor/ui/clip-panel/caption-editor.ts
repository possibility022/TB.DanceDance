import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';

import { CaptionPatch, updateCaption } from '../../model/edits';
import {
  Caption,
  CaptionPosition,
  CaptionSize,
  Clip,
  MAX_CAPTION_LENGTH,
} from '../../model/project';
import { EditorSession } from '../editor-session';
import { Choice, ChoiceOption } from '../shared/choice';
import { TimeField } from '../../../../shared/ui/time-field/time-field';

const POSITIONS: readonly ChoiceOption<CaptionPosition>[] = [
  { value: 'top', label: 'Top' },
  { value: 'middle', label: 'Middle' },
  { value: 'bottom', label: 'Bottom' },
];
const SIZES: readonly ChoiceOption<CaptionSize>[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
];

@Component({
  selector: 'app-caption-editor',
  imports: [Choice, TimeField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div>
      <label for="editor-caption-text">Text</label>
      <textarea
        id="editor-caption-text"
        class="textarea is-small"
        rows="2"
        [maxLength]="maxLength"
        [value]="caption().text"
        (input)="update({ text: $any($event.target).value }, 'caption-text')"
        (change)="session.endGroup()"
      ></textarea>
    </div>
    @if (outside()) {
      <p class="note">This part of the recording is cut off, so the caption is not shown.</p>
    }
    <div class="times">
      <app-time-field
        label="Start"
        [value]="caption().start"
        [playheadUsable]="playhead() !== null"
        (changed)="update({ start: $event })"
        (atPlayhead)="update({ start: playhead()! })"
      />
      <app-time-field
        label="End"
        [value]="caption().end"
        [playheadUsable]="playhead() !== null"
        (changed)="update({ end: $event })"
        (atPlayhead)="update({ end: playhead()! })"
      />
    </div>
    <app-choice
      legend="Position"
      [options]="positions"
      [value]="caption().position"
      (chosen)="update({ position: $event })"
    />
    <app-choice
      legend="Size"
      [options]="sizes"
      [value]="caption().size"
      (chosen)="update({ size: $event })"
    />
    <button type="button" class="button is-small is-danger is-light" (click)="removed.emit()">
      Delete caption
    </button>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.75rem;
      padding: 0.25rem 0.75rem 0.75rem;
      font-size: 0.8125rem;
    }
    label {
      display: block;
      margin-bottom: 0.25rem;
    }
    .textarea {
      min-height: 3.5rem;
      resize: vertical;
    }
    .times {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.75rem;
    }
    .button {
      justify-self: start;
    }
    @media (pointer: coarse) {
      .textarea {
        font-size: 1rem;
      }
      .button {
        height: 2.5rem;
      }
    }
  `,
})
export class CaptionEditor {
  readonly clip = input.required<Clip>();
  readonly caption = input.required<Caption>();
  readonly removed = output<void>();
  readonly session = inject(EditorSession);

  readonly positions = POSITIONS;
  readonly sizes = SIZES;
  readonly maxLength = MAX_CAPTION_LENGTH;
  readonly playhead = this.session.playheadInSelected;
  readonly outside = computed(
    () => this.caption().end <= this.clip().in || this.caption().start >= this.clip().out,
  );

  update(patch: CaptionPatch, group?: string): void {
    const project = this.session.project();
    this.session.apply(updateCaption(project, this.clip().id, this.caption().id, patch), group);
  }
}
