import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
} from '@angular/core';

import { formatExactTime, parseTime } from '../../playback/time-text';

let nextId = 0;

/** A moment in seconds, typed as text or taken from the playhead. */
@Component({
  selector: 'app-time-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label [for]="id">{{ label() }}</label>
    <input
      class="input is-small"
      type="text"
      inputmode="text"
      autocomplete="off"
      [id]="id"
      [value]="text()"
      [class.is-danger]="invalid()"
      [attr.aria-invalid]="invalid() ? 'true' : null"
      [attr.aria-describedby]="invalid() ? id + '-error' : null"
      (input)="edit($any($event.target).value)"
      (change)="commit()"
      (keydown.enter)="commit()"
      (keydown.escape)="reset()"
    />
    @if (invalid()) {
      <p class="error" role="alert" [id]="id + '-error'">Type a time such as 1:23.5</p>
    }
    @if (showButton()) {
      <button
        type="button"
        class="button is-small is-fullwidth"
        [disabled]="!playheadUsable()"
        (click)="atPlayhead.emit()"
      >
        {{ buttonText() }}
      </button>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    label {
      display: block;
      margin-bottom: 0.25rem;
      font-size: 0.8125rem;
    }
    .input {
      margin-bottom: 0.35rem;
      font-variant-numeric: tabular-nums;
    }
    .error {
      margin-bottom: 0.35rem;
      color: var(--bulma-danger-on-scheme);
      font-size: 0.75rem;
    }
    @media (pointer: coarse) {
      /* Below 16 px iOS zooms in on the field. */
      .input {
        height: 2.5rem;
        font-size: 1rem;
      }
      .button {
        height: 2.5rem;
      }
    }
  `,
})
export class TimeField {
  readonly label = input.required<string>();
  readonly value = input.required<number>();
  readonly playheadUsable = input(true);
  /** False for a field without the button that takes the time from the playhead. */
  readonly showButton = input(true);
  /** The button that takes the time from the playhead. */
  readonly buttonLabel = input('');
  readonly changed = output<number>();
  readonly atPlayhead = output<void>();

  readonly id = `time-field-${nextId++}`;
  readonly buttonText = computed(() => this.buttonLabel() || `${this.label()} at playhead`);
  readonly formatted = computed(() => formatExactTime(this.value()));
  readonly text = linkedSignal(() => this.formatted());
  readonly invalid = linkedSignal({ source: this.formatted, computation: () => false });

  edit(text: string): void {
    this.text.set(text);
    this.invalid.set(false);
  }

  reset(): void {
    this.edit(this.formatted());
  }

  commit(): void {
    // The text is rounded, so writing it back untouched would move the edge a little.
    if (this.text() === this.formatted()) return;
    const time = parseTime(this.text());
    if (time === null) {
      this.invalid.set(true);
      return;
    }
    this.changed.emit(time);
    // The limits may have given back the same value, and then nothing else corrects the text.
    this.reset();
  }
}
