import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** One or two sentences about the state of the edit, with buttons marked `action`. */
@Component({
  selector: 'app-notice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="notice"
      [class.is-danger]="tone() === 'danger'"
      [attr.role]="tone() === 'danger' ? 'alert' : 'status'"
    >
      <p><ng-content /></p>
      <div class="actions"><ng-content select="[action]" /></div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .notice {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem 1rem;
      padding: 0.5rem 1rem;
      background: var(--bulma-warning-light);
      color: var(--bulma-warning-light-invert);
      font-size: 0.875rem;
    }
    .notice.is-danger {
      background: var(--bulma-danger-light);
      color: var(--bulma-danger-light-invert);
    }
    p {
      flex: 1 1 16rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
    .actions:empty {
      display: none;
    }
  `,
})
export class Notice {
  readonly tone = input<'warning' | 'danger'>('warning');
}
