import { signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';

import { VideoInformation } from '../../../../core/api/api-models';

export const PAGE_SIZE = 50;
/** Pages read at once when hardly anything on them belongs to the user. */
const MAX_PAGES_AT_ONCE = 5;
const ENOUGH_AT_ONCE = 12;

interface Page {
  readonly items?: VideoInformation[];
  readonly totalCount?: number;
}

/** Recordings the user may edit, from an endpoint that lists others as well. */
export class RecordingList {
  readonly items = signal<readonly VideoInformation[]>([]);
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly hasMore = signal(true);
  private page = 0;
  private seen = 0;

  constructor(private readonly fetch: (page: number, size: number) => Observable<Page>) {}

  /** Reads on until there is something new to show. */
  async loadMore(): Promise<void> {
    if (this.loading() || !this.hasMore()) return;
    this.loading.set(true);
    this.failed.set(false);
    const enough = this.items().length + ENOUGH_AT_ONCE;
    try {
      for (
        let i = 0;
        i < MAX_PAGES_AT_ONCE && this.hasMore() && this.items().length < enough;
        i++
      ) {
        await this.loadPage();
      }
    } catch {
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  private async loadPage(): Promise<void> {
    const { items = [], totalCount = 0 } = await firstValueFrom(
      this.fetch(this.page + 1, PAGE_SIZE),
    );
    this.page++;
    this.seen += items.length;
    this.hasMore.set(items.length > 0 && this.seen < totalCount);
    const known = new Set(this.items().map((video) => video.blobId));
    const added = items.filter((v) => v.isOwner && v.converted && v.blobId && !known.has(v.blobId));
    this.items.update((list) => [...list, ...added]);
  }
}
