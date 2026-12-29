import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { Icon, IconName } from '../icon/icon';

/**
 * A quiet button with an icon. It stays focusable while unavailable, so pressing Undo for the last
 * time does not throw a keyboard user back to the top of the page.
 */
@Component({
  selector: 'app-tool-button',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="tool"
      [class.has-text]="showLabel()"
      [title]="tooltip()"
      [attr.aria-label]="showLabel() ? null : label()"
      [attr.aria-disabled]="unavailable() ? 'true' : null"
      [attr.aria-pressed]="toggled()"
      [attr.aria-expanded]="expanded()"
      [attr.aria-controls]="controls()"
      [attr.aria-haspopup]="popup()"
      (click)="press()"
    >
      <app-icon [name]="icon()" />
      @if (showLabel()) {
        <span>{{ label() }}</span>
      }
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
    .tool {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      min-width: var(--tool-size, 2.5rem);
      height: var(--tool-size, 2.5rem);
      padding: 0 0.6rem;
      border: 0;
      border-radius: var(--bulma-radius);
      background: transparent;
      color: var(--bulma-text-strong);
      font: inherit;
      font-size: 0.875rem;
      white-space: nowrap;
      cursor: pointer;
    }
    .tool:not([aria-disabled]):hover {
      background: var(--bulma-background-hover);
    }
    .tool[aria-pressed='true'],
    .tool[aria-expanded='true'] {
      background: var(--app-accent-soft);
      color: var(--app-accent);
    }
    .tool:not([aria-disabled]):active {
      background: var(--bulma-background-active);
    }
    .tool:focus-visible {
      outline: 2px solid var(--bulma-link);
      outline-offset: -2px;
    }
    .tool[aria-disabled] {
      opacity: 0.4;
      cursor: default;
    }
    @media (pointer: coarse) {
      .tool {
        min-width: max(2.75rem, var(--tool-size, 2.5rem));
        height: max(2.75rem, var(--tool-size, 2.5rem));
      }
    }
  `,
})
export class ToolButton {
  readonly icon = input.required<IconName>();
  readonly label = input.required<string>();
  readonly showLabel = input(false);
  /** Shown in the tooltip. */
  readonly shortcut = input('');
  readonly unavailable = input(false);
  /** For a button that turns something on and off; null for one that does something. */
  readonly toggled = input<boolean | null>(null);
  /** For a button that opens and closes something; null for one that does not. */
  readonly expanded = input<boolean | null>(null);
  /** The kind of popup the button opens, for `aria-haspopup`; null for none. */
  readonly popup = input<string | null>(null);
  /** The id of what `expanded` opens. */
  readonly controls = input<string | null>(null);
  readonly pressed = output<void>();

  readonly tooltip = computed(() =>
    this.shortcut() ? `${this.label()} (${this.shortcut()})` : this.label(),
  );

  press(): void {
    if (!this.unavailable()) this.pressed.emit();
  }
}
