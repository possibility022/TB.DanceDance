import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { AnonymousLinkTarget, AnonymousLinksService } from '../../core/api/anonymous-links.service';
import {
  AnonymousShareLinkResponse,
  CreatedAnonymousShareLinkResponse,
} from '../../core/api/api-models';
import { LongDatePipe } from '../../shared/format/long-date.pipe';
import { CopyLink } from '../../shared/ui/copy-link/copy-link';
import { buildShareMessage } from '../../shared/share/share-message';
import { ConfirmService } from '../../shared/ui/confirm/confirm.service';

/**
 * 30 days covers the usual "share last month's classes / this event with family" case while
 * keeping a forwarded link from staying open for long; up to a year can be chosen.
 */
export const DEFAULT_EXPIRATION_DAYS = 30;
/** Mirrors the server's hard limit (one year). */
export const MAX_EXPIRATION_DAYS = 365;
export const MAX_NAME_LENGTH = 100;

export const EXPIRATION_OPTIONS: readonly { days: number; label: string }[] = [
  { days: 1, label: '1 day' },
  { days: 7, label: '1 week' },
  { days: 30, label: '30 days' },
  { days: 90, label: '3 months' },
  { days: 180, label: '6 months' },
  { days: MAX_EXPIRATION_DAYS, label: '1 year' },
];

/**
 * Admin section of the group/event management pages: create a read-only link to all of the
 * target's recordings for people without an account, list the existing links and revoke them.
 * The server enforces who may do this (group admins, event owner).
 */
@Component({
  selector: 'app-anonymous-links-manager',
  imports: [ReactiveFormsModule, LongDatePipe, CopyLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './anonymous-links-manager.html',
})
export class AnonymousLinksManager implements OnInit {
  readonly target = input.required<AnonymousLinkTarget>();
  readonly targetId = input.required<string>();
  /** Group/event name, used in the ready-to-send message. */
  readonly targetName = input<string | undefined>(undefined);

  private readonly anonymousLinks = inject(AnonymousLinksService);
  private readonly confirmService = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  private readonly longDate = new LongDatePipe();
  private readonly newLinkBox = viewChild<ElementRef<HTMLElement>>('newLinkBox');

  readonly expirationOptions = EXPIRATION_OPTIONS;
  readonly maxNameLength = MAX_NAME_LENGTH;

  readonly form = inject(FormBuilder).nonNullable.group({
    expirationDays: [
      DEFAULT_EXPIRATION_DAYS,
      [Validators.required, Validators.min(1), Validators.max(MAX_EXPIRATION_DAYS)],
    ],
    name: ['', Validators.maxLength(MAX_NAME_LENGTH)],
  });

  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly links = signal<readonly AnonymousShareLinkResponse[]>([]);

  readonly creating = signal(false);
  readonly createError = signal<string | null>(null);
  /** The link just created: the only moment its url is known. */
  readonly newLink = signal<CreatedAnonymousShareLinkResponse | null>(null);
  readonly processingLinkId = signal<string | null>(null);
  readonly revokeFailed = signal(false);

  /** Prefix of element ids, unique per target type. */
  readonly idPrefix = computed(() => `anonymous-links-${this.target()}`);

  readonly newLinkMessage = computed(() => {
    const url = this.newLink()?.url;
    return url ? buildShareMessage('recordings', this.targetName(), url) : '';
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.fetch();
  }

  /** Re-reads the list without swapping it for the progress bar, so the page doesn't jump. */
  private fetch(): void {
    this.anonymousLinks
      .list(this.target(), this.targetId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.links.set(response.links ?? []);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  create(): void {
    if (this.form.invalid || this.creating()) {
      return;
    }
    const { expirationDays, name } = this.form.getRawValue();
    this.creating.set(true);
    this.createError.set(null);
    this.newLink.set(null);

    this.anonymousLinks
      .create(this.target(), this.targetId(), {
        expirationDays,
        name: name.trim() || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (link) => {
          this.creating.set(false);
          this.newLink.set(link);
          this.form.reset();
          this.fetch();
          // Move focus to the new link so keyboard and screen reader users land on it.
          afterNextRender(() => this.newLinkBox()?.nativeElement.focus(), {
            injector: this.injector,
          });
        },
        error: (error: unknown) => {
          this.creating.set(false);
          this.createError.set(
            error instanceof HttpErrorResponse && error.status === 403
              ? `Only admins of this ${this.target()} can create links.`
              : "We couldn't create the link. Please try again.",
          );
        },
      });
  }

  async revoke(link: AnonymousShareLinkResponse): Promise<void> {
    if (!link.id || this.processingLinkId()) {
      return;
    }
    const confirmed = await this.confirmService.confirm({
      title: 'Revoke link?',
      message: 'Nobody will be able to watch through it any more.',
      confirmLabel: 'Revoke link',
      danger: true,
    });
    if (!confirmed || this.processingLinkId()) {
      return;
    }
    this.processingLinkId.set(link.id);
    this.revokeFailed.set(false);
    this.anonymousLinks
      .revoke(link.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.processingLinkId.set(null);
          if (this.newLink()?.id === link.id) {
            this.newLink.set(null);
          }
          this.fetch();
        },
        error: () => {
          this.processingLinkId.set(null);
          this.revokeFailed.set(true);
        },
      });
  }

  /** Accessible name of a link's revoke button, so screen reader users know which one it is. */
  revokeLabel(link: AnonymousShareLinkResponse): string {
    return link.name
      ? `Revoke link “${link.name}”`
      : `Revoke link created ${this.longDate.transform(link.createdAt)}`;
  }
}
