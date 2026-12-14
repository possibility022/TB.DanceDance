import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';

let nextId = 0;

/**
 * A modal dialog, open for as long as it exists. The browser keeps the focus inside.
 * Content marked with `footer` goes to the bottom.
 */
@Component({
  selector: 'app-editor-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialog
      [attr.aria-labelledby]="titleId"
      (cancel)="onCancel($event)"
      (close)="onClose()"
      (pointerdown)="onPointerDown($event)"
      (click)="onClick($event)"
    >
      <div class="window">
        <header>
          <h2 class="title is-5 mb-0" tabindex="-1" autofocus [id]="titleId">{{ heading() }}</h2>
          @if (closable()) {
            <button
              type="button"
              class="delete"
              aria-label="Close dialog"
              (click)="close()"
            ></button>
          }
        </header>
        <div class="body"><ng-content /></div>
        <footer><ng-content select="[footer]" /></footer>
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      width: min(40rem, 100vw - 1.5rem);
      max-width: none;
      max-height: calc(100dvh - 1.5rem);
      margin: auto;
      padding: 0;
      border: 0;
      border-radius: var(--bulma-radius-large);
      background: var(--bulma-scheme-main);
      color: var(--bulma-text);
      overflow: hidden;
    }
    dialog::backdrop {
      background: hsl(221 14% 4% / 0.6);
    }
    .window {
      display: flex;
      flex-direction: column;
      max-height: inherit;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 1rem 1.25rem;
      border-bottom: 1px solid var(--bulma-border-weak);
    }
    h2:focus {
      outline: none;
    }
    .body {
      flex: 1 1 auto;
      min-height: 0;
      padding: 1.25rem;
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    footer {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
      padding: 0.75rem 1.25rem;
      border-top: 1px solid var(--bulma-border-weak);
    }
  `,
})
export class EditorDialog {
  readonly heading = input.required<string>();
  /** False while something runs that must not be interrupted by accident. */
  readonly closable = input(true);
  readonly closed = output<void>();

  readonly titleId = `editor-dialog-${nextId++}`;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private pressedBackdrop = false;
  private destroyed = false;

  constructor() {
    const doc = inject(DOCUMENT);
    const opener = doc.activeElement;
    afterNextRender(() => this.dialog().nativeElement.showModal());
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      // The dialog is removed without being closed, so the browser does not do this.
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    });
  }

  close(): void {
    if (this.closable()) this.closed.emit();
  }

  onCancel(event: Event): void {
    // Without a user action the browser may not let us refuse; then `close` follows.
    if (!event.cancelable) return;
    event.preventDefault();
    this.close();
  }

  /** The browser closed it anyway, for example after a second Back on Android. */
  onClose(): void {
    if (this.destroyed) return;
    if (this.closable()) this.closed.emit();
    else this.dialog().nativeElement.showModal();
  }

  onPointerDown(event: Event): void {
    this.pressedBackdrop = event.target === this.dialog().nativeElement;
  }

  /**
   * Everything visible is inside `.window`, so a click on the dialog itself is on the backdrop.
   * The press must start there too: selecting text can end outside the window.
   */
  onClick(event: Event): void {
    const onBackdrop = this.pressedBackdrop && event.target === this.dialog().nativeElement;
    this.pressedBackdrop = false;
    if (onBackdrop) this.close();
  }
}
