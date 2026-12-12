import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

let nextId = 0;

/** A slider with its name and value above it. */
@Component({
  selector: 'app-slider-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      <label [for]="id">{{ label() }}</label>
      <output [for]="id">{{ text() }}</output>
    </div>
    <input
      type="range"
      [id]="id"
      [min]="min()"
      [max]="max()"
      [step]="step()"
      [value]="value()"
      [disabled]="disabled()"
      [attr.aria-valuetext]="text()"
      (input)="moved.emit($any($event.target).valueAsNumber)"
      (change)="released.emit()"
      (pointerup)="released.emit()"
      (blur)="released.emit()"
    />
  `,
  styles: `
    :host {
      display: block;
    }
    .head {
      display: flex;
      justify-content: space-between;
      font-size: 0.8125rem;
    }
    output {
      font-variant-numeric: tabular-nums;
    }
    input {
      display: block;
      width: 100%;
      height: 1.75rem;
      margin: 0;
      accent-color: var(--bulma-link);
    }
    input:focus-visible {
      border-radius: var(--bulma-radius);
      outline: 2px solid var(--bulma-link);
      outline-offset: 2px;
    }
    @media (pointer: coarse) {
      input {
        height: 2.5rem;
      }
    }
  `,
})
export class SliderField {
  readonly label = input.required<string>();
  readonly value = input.required<number>();
  readonly min = input.required<number>();
  readonly max = input.required<number>();
  readonly step = input.required<number>();
  /** The value in words, for example "80 %". */
  readonly text = input.required<string>();
  readonly disabled = input(false);
  /** Many times during one drag. */
  readonly moved = output<number>();
  /** The end of a drag or key press. A drag back to the start value has no `change`. */
  readonly released = output<void>();

  readonly id = `editor-slider-${nextId++}`;
}
