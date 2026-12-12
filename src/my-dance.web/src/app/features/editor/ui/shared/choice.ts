import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

export interface ChoiceOption<T> {
  readonly value: T;
  readonly label: string;
}

let nextId = 0;

/** A few options next to each other, one of which is chosen. */
@Component({
  selector: 'app-choice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset>
      <legend [class.is-sr-only]="legendHidden()">{{ legend() }}</legend>
      <div class="options">
        @for (option of options(); track option.value) {
          <label>
            <input
              type="radio"
              [name]="name"
              [checked]="option.value === value()"
              (change)="chosen.emit(option.value)"
            />
            <span>{{ option.label }}</span>
          </label>
        }
      </div>
    </fieldset>
  `,
  styles: `
    :host {
      display: block;
    }
    legend {
      margin-bottom: 0.25rem;
      font-size: 0.8125rem;
    }
    .options {
      display: flex;
      gap: 2px;
      padding: 2px;
      border-radius: var(--bulma-radius);
      background: var(--bulma-background);
    }
    label {
      position: relative;
      flex: 1 1 0;
      min-width: 0;
      cursor: pointer;
    }
    input {
      position: absolute;
      inset: 0;
      opacity: 0;
      cursor: inherit;
    }
    span {
      display: block;
      padding: 0.35rem 0.15rem;
      border-radius: calc(var(--bulma-radius) - 2px);
      color: var(--bulma-text-strong);
      font-size: 0.8125rem;
      line-height: 1.4;
      text-align: center;
      white-space: nowrap;
    }
    label:hover span {
      background: var(--bulma-background-hover);
    }
    input:checked + span {
      background: var(--bulma-scheme-main);
      box-shadow: 0 0 0 1.5px var(--bulma-link);
      font-weight: 600;
    }
    input:focus-visible + span {
      outline: 2px solid var(--bulma-link);
      outline-offset: 2px;
    }
    @media (pointer: coarse) {
      span {
        padding-block: 0.6rem;
      }
    }
  `,
})
export class Choice<T extends string | number> {
  readonly legend = input.required<string>();
  readonly legendHidden = input(false);
  readonly options = input.required<readonly ChoiceOption<T>[]>();
  /** None is marked when the value is not one of the options. */
  readonly value = input.required<T>();
  readonly chosen = output<T>();

  readonly name = `editor-choice-${nextId++}`;
}
