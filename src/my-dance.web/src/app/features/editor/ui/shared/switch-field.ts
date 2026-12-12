import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

@Component({
  selector: 'app-switch-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label>
      <span>{{ label() }}</span>
      <input
        type="checkbox"
        role="switch"
        [checked]="value()"
        (change)="changed.emit($any($event.target).checked)"
      />
    </label>
  `,
  styles: `
    :host {
      display: block;
    }
    label {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: 1.75rem;
      cursor: pointer;
    }
    input {
      appearance: none;
      position: relative;
      flex: none;
      width: 2.5rem;
      height: 1.5rem;
      margin: 0;
      border-radius: 1rem;
      /* Dark enough to see the switch on white when it is off. */
      background: hsl(221 10% 52%);
      cursor: inherit;
      transition: background 120ms;
    }
    input::after {
      content: '';
      position: absolute;
      inset: 3px auto auto 3px;
      width: calc(1.5rem - 6px);
      height: calc(1.5rem - 6px);
      border-radius: 50%;
      background: #fff;
      transition: transform 120ms;
    }
    input:checked {
      background: var(--bulma-link);
    }
    input:checked::after {
      transform: translateX(1rem);
    }
    input:focus-visible {
      outline: 2px solid var(--bulma-link);
      outline-offset: 2px;
    }
    @media (pointer: coarse) {
      label {
        min-height: 2.5rem;
      }
    }
  `,
})
export class SwitchField {
  readonly label = input.required<string>();
  readonly value = input.required<boolean>();
  readonly changed = output<boolean>();
}
