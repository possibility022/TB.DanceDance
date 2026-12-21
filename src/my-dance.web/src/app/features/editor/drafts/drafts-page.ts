import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';

import { formatTime } from '../model/timeline';
import { DraftStore, DraftSummary } from './draft-store';
import { LongDatePipe } from '../../../shared/format/long-date.pipe';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';
import { ConfirmService } from '../../../shared/ui/confirm/confirm.service';

/** Edits stored in this browser. */
@Component({
  selector: 'app-drafts-page',
  imports: [RouterLink, DatePipe, LongDatePipe, EmptyState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './drafts-page.html',
  styles: `
    .drafts-page__list {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .drafts-page__info {
      flex: 1 1 16rem;
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class DraftsPage {
  private readonly store = inject(DraftStore);
  private readonly confirmService = inject(ConfirmService);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly drafts = signal<readonly DraftSummary[]>([]);
  readonly deletingId = signal<string | null>(null);
  readonly deletingAll = signal(false);
  readonly deleteProblem = signal<string | null>(null);
  readonly deletedAll = signal(false);

  readonly formatTime = formatTime;

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.failed.set(false);
    try {
      this.drafts.set(await this.store.list());
    } catch {
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  /** The name, or what stands in for it. */
  title(draft: DraftSummary): string {
    if (!draft.readable) return 'This edit can’t be opened';
    return draft.name || 'Untitled edit';
  }

  async onDelete(draft: DraftSummary): Promise<void> {
    if (this.deletingId() || this.deletingAll()) return;
    const question = draft.readable
      ? `Delete “${this.title(draft)}”? Your recordings are not affected.`
      : 'Delete this edit that can’t be opened? Your recordings are not affected.';
    const confirmed = await this.confirmService.confirm({
      title: 'Delete edit?',
      message: question,
      confirmLabel: 'Delete edit',
      danger: true,
    });
    if (!confirmed || this.deletingId() || this.deletingAll()) return;

    this.deletingId.set(draft.id);
    this.deleteProblem.set(null);
    this.deletedAll.set(false);
    try {
      await this.store.delete(draft.id);
      this.drafts.update((drafts) => drafts.filter((d) => d.id !== draft.id));
      // The button that had the focus is gone.
      this.heading().nativeElement.focus();
    } catch {
      this.deleteProblem.set('We couldn’t delete this edit. Please try again.');
    } finally {
      this.deletingId.set(null);
    }
  }

  async onDeleteAll(): Promise<void> {
    if (this.deletingId() || this.deletingAll()) return;
    const question =
      'Delete all your edits in this browser? This can’t be undone. Your recordings are not affected.';
    const confirmed = await this.confirmService.confirm({
      title: 'Delete all edits?',
      message: question,
      confirmLabel: 'Delete all edits',
      danger: true,
    });
    if (!confirmed || this.deletingId() || this.deletingAll()) return;

    this.deletingAll.set(true);
    this.deleteProblem.set(null);
    try {
      await this.store.deleteAll();
      this.drafts.set([]);
      this.deletedAll.set(true);
      this.heading().nativeElement.focus();
    } catch {
      this.deleteProblem.set('We couldn’t delete your edits. Please try again.');
    } finally {
      this.deletingAll.set(false);
    }
  }
}
