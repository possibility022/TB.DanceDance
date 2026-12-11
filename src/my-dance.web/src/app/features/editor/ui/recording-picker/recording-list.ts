import { signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';

import { VideoInformation } from '../../../../core/api/api-models';

export const PAGE_SIZE = 50;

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
  private wanted = false;

  constructor(private readonly fetch: (page: number, size: number) => Observable<Page>) {}

  /** Reads on until there is something new to show: many pages may hold only other people's. */
  async loadMore(): Promise<void> {
    this.wanted = true;
    if (this.loading() || !this.hasMore()) return;
    this.loading.set(true);
    this.failed.set(false);
    const before = this.items().length;
    try {
      while (this.wanted && this.hasMore() && this.items().length === before) {
        await this.loadPage();
      }
    } catch {
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  /** Ends the search after the current page, when nobody looks at this list any more. */
  stop(): void {
    this.wanted = false;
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
