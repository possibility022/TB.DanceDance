import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** A part of the panel that can be folded away. */
@Component({
  selector: 'app-panel-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details [open]="initiallyOpen()">
      <summary>
        <h3>{{ heading() }}</h3>
        <span class="note">{{ note() }}</span>
      </summary>
      <div class="fields"><ng-content /></div>
    </details>
  `,
  styles: `
    :host {
      display: block;
      border-bottom: 1px solid var(--bulma-border-weak);
    }
    summary {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      min-height: 2.75rem;
      padding: 0 1rem;
      cursor: pointer;
      list-style: none;
    }
    summary::-webkit-details-marker {
      display: none;
    }
    summary::after {
      width: 0.45rem;
      height: 0.45rem;
      margin-right: 0.2rem;
      border: solid currentColor;
      border-width: 0 2px 2px 0;
      content: '';
      rotate: 45deg;
      translate: 0 -2px;
    }
    details[open] > summary::after {
      rotate: 225deg;
      translate: 0 2px;
    }
    summary:hover {
      background: var(--bulma-background);
    }
    summary:focus-visible {
      outline: 2px solid var(--bulma-link);
      outline-offset: -2px;
    }
    h3 {
      color: var(--bulma-text-strong);
      font-size: 0.875rem;
      font-weight: 600;
    }
    .note {
      flex: 1;
      font-size: 0.8125rem;
      text-align: right;
    }
    .fields {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.75rem;
      /* Bulma lets everything inherit this, but what is inside <details> does not get it. */
      box-sizing: border-box;
      padding: 0.15rem 1rem 1rem;
    }
  `,
})
export class PanelSection {
  readonly heading = input.required<string>();
  /** The current setting in a word, so that a folded section still tells something. */
  readonly note = input('');
  readonly initiallyOpen = input(false);
}
