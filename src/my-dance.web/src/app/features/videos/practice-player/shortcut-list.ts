import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { SHORTCUT_LIST } from './player-shortcuts';

/** The keys of the player, folded away until asked for, or flat. */
@Component({
  selector: 'app-shortcut-list',
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (folded()) {
      <details class="shortcuts">
        <summary>Keyboard shortcuts</summary>
        <ng-container *ngTemplateOutlet="body" />
      </details>
    } @else {
      <div class="shortcuts">
        <ng-container *ngTemplateOutlet="body" />
      </div>
    }
    <ng-template #body>
      <p class="is-size-7 mt-2">Speed keys work only while Options is open.</p>
      <dl>
        @for (item of list; track item.text) {
          <div>
            <dt>
              {{ item.text }}
              @if (item.optionsOnly) {
                <span class="is-size-7">(Options)</span>
              }
            </dt>
            <dd>
              <kbd>{{ item.keys }}</kbd>
            </dd>
          </div>
        }
      </dl>
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
      font-size: 0.875rem;
    }
    summary {
      cursor: pointer;
      color: var(--bulma-link-text);
    }
    summary:focus-visible {
      outline: 2px solid var(--bulma-link);
      outline-offset: 2px;
    }
    dl {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
      gap: 0.25rem 1.5rem;
      margin-top: 0.5rem;
    }
    dl > div {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
    }
  `,
})
export class ShortcutList {
  readonly list = SHORTCUT_LIST;
  /** Folded away in a summary, or shown flat, as in a popover of its own. */
  readonly folded = input(true);
}
