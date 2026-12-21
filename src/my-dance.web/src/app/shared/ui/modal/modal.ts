import { DOCUMENT } from '@angular/common';
import { DestroyRef, Directive, ElementRef, effect, inject, input, output } from '@angular/core';

/**
 * Dialog behaviour for a Bulma `.modal`: dialog semantics, Escape to close, focus moved into
 * the dialog when it opens (to `appModalFocus` when given, else its `.modal-card-title`, else the
 * first control), kept inside it
 * while it is open (Tab wraps round) and given back to where it was when it closes.
 */
@Directive({
  selector: '[appModal]',
  host: {
    role: 'dialog',
    'aria-modal': 'true',
    '(document:keydown.escape)': 'onEscape($event)',
    '(keydown.tab)': 'onTab($event)',
    '(keydown.shift.tab)': 'onTab($event)',
  },
})
export class Modal {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly doc = inject(DOCUMENT);

  /** Whether the dialog is showing. */
  readonly open = input.required<boolean>({ alias: 'appModal' });
  /** A selector for the element to focus when it opens, e.g. the field of a one-field form. */
  readonly initialFocus = input<string | null>(null, { alias: 'appModalFocus' });
  /** Asked to close (Escape). */
  readonly dismiss = output<void>();

  private returnFocusTo: HTMLElement | null = null;

  constructor() {
    // The page behind an open dialog must not scroll (Bulma's `is-clipped` on <html>).
    inject(DestroyRef).onDestroy(() => this.clip(false));
    effect(() => {
      this.clip(this.open());
      if (this.open()) {
        const active = this.doc.activeElement;
        this.returnFocusTo = active instanceof HTMLElement ? active : null;
        // Wait for the dialog's content to render before moving focus into it.
        setTimeout(() => this.focusInside());
      } else if (this.returnFocusTo) {
        const target = this.returnFocusTo;
        this.returnFocusTo = null;
        if (target.isConnected) {
          target.focus();
        }
      }
    });
  }

  /**
   * Tracks this dialog in the stack of open ones. A dialog opened over another (a confirm over the
   * Add recordings dialog) takes Escape first, and the page stays clipped until the last one closes.
   */
  private clip(on: boolean): void {
    const index = openModals.indexOf(this);
    if (on && index === -1) {
      openModals.push(this);
    } else if (!on && index !== -1) {
      openModals.splice(index, 1);
    } else {
      return;
    }
    this.doc.documentElement.classList.toggle('is-clipped', openModals.length > 0);
  }

  onEscape(event?: Event): void {
    if (this.open() && openModals[openModals.length - 1] === this) {
      // Used: nothing behind the dialog (the options of the player) acts on the same key.
      event?.preventDefault();
      this.dismiss.emit();
    }
  }

  /** Tab from the last control goes to the first, Shift+Tab from the first to the last. */
  onTab(event: Event): void {
    if (!this.open()) {
      return;
    }
    const items = this.focusable();
    if (items.length === 0) {
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = this.doc.activeElement;
    const backwards = (event as KeyboardEvent).shiftKey;
    if (backwards && (active === first || !items.includes(active as HTMLElement))) {
      event.preventDefault();
      last.focus();
    } else if (!backwards && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  private focusable(): HTMLElement[] {
    const selector =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
      'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return [...this.host.nativeElement.querySelectorAll<HTMLElement>(selector)].filter(
      (el) => !el.closest('[hidden]') && el.getClientRects().length > 0,
    );
  }

  private focusInside(): void {
    const root = this.host.nativeElement;
    if (!this.open() || root.contains(this.doc.activeElement)) {
      return;
    }
    const preferred = this.initialFocus();
    const target =
      (preferred ? root.querySelector<HTMLElement>(preferred) : null) ??
      root.querySelector<HTMLElement>('.modal-card-title') ??
      root.querySelector<HTMLElement>('input, select, textarea, button');
    target?.focus();
  }
}

/** Open dialogs, the topmost last. */
const openModals: Modal[] = [];

/** Whether a dialog is open: the shortcuts of the page behind it must keep still. */
export function anyModalOpen(): boolean {
  return openModals.length > 0;
}
