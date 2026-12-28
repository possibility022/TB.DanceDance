import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  Renderer2,
  afterNextRender,
  effect,
  inject,
  model,
  viewChild,
} from '@angular/core';

import { ToolButton } from '../../../shared/ui/tool-button/tool-button';
import { ShortcutList } from './shortcut-list';

/** A desktop with a mouse: the screens that have the button for the list; the styles say the same. */
export const DESKTOP_QUERY = '(hover: hover) and (pointer: fine) and (min-width: 1024px)';

let nextId = 0;

/**
 * The button for the list of keys, and the list under it. Lies in a row of controls: the list hangs
 * from the nearest positioned element around it, `--edge` from its right side.
 */
@Component({
  selector: 'app-shortcuts-popover',
  imports: [ShortcutList, ToolButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-tool-button
      class="opener"
      icon="help"
      label="Keyboard shortcuts"
      popup="dialog"
      [expanded]="open()"
      [controls]="id"
      (pressed)="toggle()"
    />
    <div
      #list
      class="shortcuts-pop"
      role="dialog"
      aria-label="Keyboard shortcuts"
      tabindex="-1"
      [id]="id"
      [hidden]="!open()"
    >
      <app-shortcut-list [folded]="false" />
    </div>
  `,
  styles: `
    :host {
      display: contents;
    }
    app-tool-button,
    .shortcuts-pop {
      pointer-events: var(--press, auto);
    }
    /* The list is for a keyboard and a mouse; a phone has no use for it. */
    .opener,
    .shortcuts-pop {
      display: none;
    }
    .shortcuts-pop {
      position: absolute;
      top: 4.25rem;
      right: var(--edge);
      box-sizing: border-box;
      width: min(34rem, calc(100vw - 2 * var(--edge)));
      max-height: calc(100vh - 6rem);
      max-height: calc(100dvh - 6rem);
      padding: 0.75rem 1rem;
      overflow-y: auto;
      border: 1px solid hsl(0 0% 100% / 0.16);
      border-radius: var(--bulma-radius);
      background: hsl(0 0% 8% / 0.94);
      box-shadow: 0 4px 16px hsl(0 0% 0% / 0.4);
    }
    .shortcuts-pop:focus-visible {
      outline: 2px solid #fff;
      outline-offset: -2px;
    }
    @media (hover: hover) and (pointer: fine) and (min-width: 1024px) {
      .opener {
        display: inline-flex;
      }
      .shortcuts-pop:not([hidden]) {
        display: block;
      }
    }
  `,
})
export class ShortcutsPopover {
  readonly open = model(false);
  readonly id = `player-shortcuts-${nextId++}`;

  private readonly doc = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly renderer = inject(Renderer2);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');

  constructor() {
    // Listens while the list is open, and to nothing otherwise.
    effect((onCleanup) => {
      if (this.open()) onCleanup(this.watch());
    });
  }

  toggle(): void {
    if (this.open()) {
      this.close(true);
      return;
    }
    this.open.set(true);
    afterNextRender(() => this.list().nativeElement.focus(), { injector: this.injector });
  }

  /** Puts the list away; the focus goes back to its button when asked. */
  close(returnFocus: boolean): void {
    if (!this.open()) return;
    this.open.set(false);
    if (returnFocus) this.host.nativeElement.querySelector('button')?.focus();
  }

  /** Whether a node is in the list, or in the button that opens it. */
  contains(target: EventTarget | null): boolean {
    return target instanceof Node && this.host.nativeElement.contains(target);
  }

  /**
   * A click or a move of the focus elsewhere puts the list away, and so does a screen that no
   * longer has the button for it (a tablet turned, a window made narrow).
   */
  private watch(): () => void {
    const stops = [
      this.renderer.listen('document', 'click', (event: MouseEvent) => {
        if (!this.contains(event.target)) this.close(false);
      }),
      this.renderer.listen('document', 'focusout', (event: FocusEvent) => {
        // No new target is a window that lost the focus, not a person who went elsewhere.
        if (event.relatedTarget && !this.contains(event.relatedTarget)) this.close(false);
      }),
    ];
    const query = this.doc.defaultView?.matchMedia?.(DESKTOP_QUERY);
    if (query) {
      const changed = (event: { matches: boolean }) => {
        if (!event.matches) this.close(false);
      };
      query.addEventListener('change', changed);
      stops.push(() => query.removeEventListener('change', changed));
    }
    return () => stops.forEach((stop) => stop());
  }
}
