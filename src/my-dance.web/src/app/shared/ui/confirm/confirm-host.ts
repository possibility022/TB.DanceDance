import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';

import { Modal } from '../modal/modal';
import { ConfirmService } from './confirm.service';

/** Draws the question of {@link ConfirmService} as a Bulma modal card. Placed once, in the app shell. */
@Component({
  selector: 'app-confirm-host',
  imports: [Modal, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="modal confirm-dialog"
      [class.is-active]="open()"
      [appModal]="open()"
      [appModalFocus]="prompt() ? '#confirm-dialog-field' : null"
      (dismiss)="cancel()"
      aria-labelledby="confirm-dialog-title"
      [attr.aria-describedby]="confirm() ? 'confirm-dialog-message' : null"
    >
      <div class="modal-background" (click)="cancel()"></div>
      @if (request(); as request) {
        <form class="modal-card" novalidate (submit)="submit($event)">
          <header class="modal-card-head">
            <h2 class="modal-card-title" id="confirm-dialog-title" tabindex="-1">
              {{ request.options.title }}
            </h2>
            <button type="button" class="delete" aria-label="Close dialog" (click)="cancel()"></button>
          </header>
          <section class="modal-card-body">
            @if (confirm(); as options) {
              <p id="confirm-dialog-message" class="confirm-dialog__message">{{ options.message }}</p>
            }
            @if (prompt(); as options) {
              <div class="field mb-0">
                <label class="label" for="confirm-dialog-field">{{ options.label }}</label>
                <div class="control">
                  <input
                    id="confirm-dialog-field"
                    class="input"
                    type="text"
                    autocomplete="off"
                    [class.is-danger]="error()"
                    [formControl]="field"
                    [attr.maxlength]="options.maxLength ?? null"
                    [attr.aria-required]="options.required ? 'true' : null"
                    [attr.aria-invalid]="error() ? 'true' : null"
                    [attr.aria-describedby]="error() ? 'confirm-dialog-error' : null"
                  />
                </div>
                @if (error(); as message) {
                  <p id="confirm-dialog-error" class="help is-danger">{{ message }}</p>
                }
              </div>
            }
          </section>
          <footer class="modal-card-foot">
            <button type="button" class="button confirm-dialog__cancel" (click)="cancel()">Cancel</button>
            <button
              type="submit"
              class="button confirm-dialog__ok"
              [class.is-danger]="danger()"
              [class.is-primary]="!danger()"
            >
              {{ request.options.confirmLabel || 'OK' }}
            </button>
          </footer>
        </form>
      }
    </div>
  `,
  styles: `
    .modal-card {
      width: min(32rem, calc(100vw - 2rem));
    }

    .confirm-dialog__message {
      overflow-wrap: anywhere;
    }
  `,
})
export class ConfirmHost {
  private readonly service = inject(ConfirmService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly request = this.service.request;
  readonly open = computed(() => this.request() !== null);
  readonly confirm = computed(() => {
    const request = this.request();
    return request?.kind === 'confirm' ? request.options : null;
  });
  readonly prompt = computed(() => {
    const request = this.request();
    return request?.kind === 'prompt' ? request.options : null;
  });
  readonly danger = computed(() => this.confirm()?.danger === true);

  readonly field = new FormControl('', { nonNullable: true });
  /** Errors show once the user has tried to submit. */
  private readonly tried = signal(false);
  private readonly invalid = signal(false);
  readonly error = computed(() => {
    const options = this.prompt();
    if (!options || !this.tried() || !this.invalid()) {
      return null;
    }
    return this.message(options.label, options.maxLength);
  });

  constructor() {
    effect(() => {
      const options = this.prompt();
      this.tried.set(false);
      const validators: ValidatorFn[] = [];
      if (options?.required) {
        validators.push(Validators.required, blankValidator);
      }
      if (options?.maxLength !== undefined) {
        validators.push(Validators.maxLength(options.maxLength));
      }
      this.field.setValidators(validators);
      this.field.setValue(options?.value ?? '');
      this.invalid.set(this.field.invalid);
    });
    this.field.valueChanges.subscribe(() => this.invalid.set(this.field.invalid));

    // A question that replaces another keeps the dialog open, so the Modal moves no focus: do it
    // here, to the new field or title, as it would on opening.
    let shown: unknown = null;
    effect(() => {
      const request = this.request();
      const replaced = shown !== null && request !== null && request !== shown;
      shown = request;
      if (replaced) {
        afterNextRender(
          () =>
            this.host.nativeElement
              .querySelector<HTMLElement>(this.prompt() ? '#confirm-dialog-field' : '.modal-card-title')
              ?.focus(),
          { injector: this.injector },
        );
      }
    });
  }

  submit(event: Event): void {
    event.preventDefault();
    if (this.prompt()) {
      this.tried.set(true);
      this.invalid.set(this.field.invalid);
      if (this.field.invalid) {
        return;
      }
      this.service.answer(this.field.value.trim());
    } else {
      this.service.answer(true);
    }
  }

  cancel(): void {
    this.service.answer(null);
  }

  private message(label: string, maxLength: number | undefined): string {
    if (this.field.hasError('required') || this.field.hasError('blank')) {
      return `Enter a ${label.toLowerCase()}.`;
    }
    return `Use at most ${maxLength} characters.`;
  }
}

/** Only spaces count as empty. */
const blankValidator: ValidatorFn = (control) =>
  typeof control.value === 'string' && control.value.trim() === '' && control.value !== ''
    ? { blank: true }
    : null;
