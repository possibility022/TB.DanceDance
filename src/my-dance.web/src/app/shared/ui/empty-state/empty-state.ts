import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * An empty list or page: a short heading, an optional explanation and the next step
 * (projected buttons or links). The heading is a styled paragraph so it never breaks the
 * page's heading order.
 */
@Component({
  selector: 'app-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty-state">
      <p class="title is-5 mb-2">{{ heading() }}</p>
      @if (message()) {
        <p class="has-text-text-weak empty-state__message">{{ message() }}</p>
      }
      <div class="buttons is-centered mb-0 empty-state__actions">
        <ng-content />
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .empty-state {
      padding: 2.5rem 1.5rem;
      text-align: center;
      border: 1px dashed var(--bulma-border);
      border-radius: var(--app-card-radius);
      background: var(--bulma-scheme-main-bis);
    }
    .empty-state__message {
      max-width: 36rem;
      margin: 0 auto;
    }
    .empty-state__actions:not(:empty) {
      margin-top: 1.25rem;
    }
  `,
})
export class EmptyState {
  readonly heading = input.required<string>();
  readonly message = input('');
}
