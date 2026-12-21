import { Injectable, inject, signal } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';

/** What a confirm dialog asks. */
export interface ConfirmOptions {
  readonly title: string;
  readonly message: string;
  /** The action, e.g. "Delete recording". Defaults to "OK". */
  readonly confirmLabel?: string;
  /** A destructive action: the button is red. */
  readonly danger?: boolean;
}

/** What a prompt dialog asks. */
export interface PromptOptions {
  readonly title: string;
  /** The label of the text field. */
  readonly label: string;
  /** The starting text. */
  readonly value?: string;
  /** Defaults to "OK". */
  readonly confirmLabel?: string;
  readonly maxLength?: number;
  readonly required?: boolean;
}

export type DialogRequest =
  | { readonly kind: 'confirm'; readonly options: ConfirmOptions; readonly done: (ok: boolean) => void }
  | {
      readonly kind: 'prompt';
      readonly options: PromptOptions;
      readonly done: (value: string | null) => void;
    };

/**
 * Styled replacements for `window.confirm()` and `window.prompt()`. The dialog itself is drawn by
 * the one `<app-confirm-host>` in the app shell. A new question cancels one still open, and so
 * does leaving the page (Back): the question belongs to the page that asked it.
 */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  private readonly current = signal<DialogRequest | null>(null);
  /** The open question, for the host. */
  readonly request = this.current.asReadonly();

  constructor() {
    // Lives as long as the app: no unsubscribe.
    inject(Router)
      .events.pipe(filter((event) => event instanceof NavigationStart))
      .subscribe(() => this.answer(null));
  }

  /** Resolves to true when the user confirms, false when they cancel. */
  confirm(options: ConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
      this.show({ kind: 'confirm', options, done: resolve });
    });
  }

  /** Resolves to the entered text (trimmed), or null when the user cancels. */
  prompt(options: PromptOptions): Promise<string | null> {
    return new Promise((resolve) => {
      this.show({ kind: 'prompt', options, done: resolve });
    });
  }

  /** The host's answer to the open question. */
  answer(value: boolean | string | null): void {
    const request = this.current();
    if (!request) {
      return;
    }
    this.current.set(null);
    if (request.kind === 'confirm') {
      request.done(value === true);
    } else {
      request.done(typeof value === 'string' ? value : null);
    }
  }

  private show(request: DialogRequest): void {
    this.answer(null);
    this.current.set(request);
  }
}
