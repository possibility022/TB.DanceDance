import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';

import { formatTime } from '../model/timeline';
import { DraftStore, DraftSummary } from './draft-store';

/** Edits stored in this browser. */
@Component({
  selector: 'app-drafts-page',
  imports: [RouterLink, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './drafts-page.html',
})
export class DraftsPage {
  private readonly store = inject(DraftStore);
  private readonly doc = inject(DOCUMENT);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly drafts = signal<readonly DraftSummary[]>([]);
  readonly deletingId = signal<string | null>(null);
  readonly deleteFailed = signal(false);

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

  async onDelete(draft: DraftSummary): Promise<void> {
    if (this.deletingId()) return;
    const confirmed = this.doc.defaultView?.confirm(
      `Delete “${draft.name || 'Untitled edit'}”? Your recordings are not affected.`,
    );
    if (!confirmed) return;

    this.deletingId.set(draft.id);
    this.deleteFailed.set(false);
    try {
      await this.store.delete(draft.id);
      this.drafts.update((drafts) => drafts.filter((d) => d.id !== draft.id));
      // The button that had the focus is gone.
      this.heading().nativeElement.focus();
    } catch {
      this.deleteFailed.set(true);
    } finally {
      this.deletingId.set(null);
    }
  }
}
