import { ChangeDetectionStrategy, Component, input } from '@angular/core';

let nextId = 0;

/** A small card of the options: a title and what belongs under it. */
@Component({
  selector: 'app-option-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'group', '[attr.aria-labelledby]': 'id' },
  template: `
    <h2 class="title is-6" [id]="id">{{ title() }}</h2>
    <ng-content />
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      padding: 0.75rem;
      border: 1px solid var(--bulma-border-weak);
      border-radius: var(--bulma-radius);
      background: var(--bulma-scheme-main);
    }
    .title {
      margin-bottom: 0.5rem;
    }
  `,
})
export class OptionCard {
  readonly title = input.required<string>();
  readonly id = `option-card-${nextId++}`;
}
