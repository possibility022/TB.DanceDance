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
import { Meta } from '@angular/platform-browser';
import { forkJoin } from 'rxjs';

import { AnonymousLinksService } from '../../core/api/anonymous-links.service';
import { AnonymousShareInfoResponse, AnonymousSharedVideo } from '../../core/api/api-models';
import { LongDatePipe } from '../../shared/format/long-date.pipe';

export const PAGE_SIZE = 24;

type Failure = 'unavailable' | 'throttled' | 'error';

/**
 * Public, read-only page behind an anonymous share link (`/view/:token`): the recordings of one
 * group or event, playable without an account. Nothing here needs or offers a sign-in, and
 * there are no comments or actions besides watching.
 */
@Component({
  selector: 'app-anonymous-view',
  imports: [LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './anonymous-view.html',
  styleUrl: './anonymous-view.scss',
})
export class AnonymousView implements OnInit {
  /** Bound from the route `:token` param via withComponentInputBinding(). */
  readonly token = input.required<string>();

  private readonly anonymousLinks = inject(AnonymousLinksService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly meta = inject(Meta);

  private readonly playerTitle = viewChild<ElementRef<HTMLElement>>('playerTitle');

  readonly loading = signal(true);
  readonly failure = signal<Failure | null>(null);
  readonly info = signal<AnonymousShareInfoResponse | null>(null);
  readonly videos = signal<readonly AnonymousSharedVideo[]>([]);
  readonly totalCount = signal(0);
  readonly loadingMore = signal(false);
  readonly loadMoreFailed = signal(false);
  private currentPage = 0;

  readonly selected = signal<AnonymousSharedVideo | null>(null);

  readonly canLoadMore = computed(() => this.videos().length < this.totalCount());
  readonly streamUrl = computed(() => {
    const videoId = this.selected()?.videoId;
    return videoId ? this.anonymousLinks.streamUrl(this.token(), videoId) : null;
  });

  constructor() {
    // A link may end up somewhere public; keep the page out of search engines.
    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
    this.destroyRef.onDestroy(() => this.meta.removeTag("name='robots'"));
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.failure.set(null);

    forkJoin({
      info: this.anonymousLinks.getInfo(this.token()),
      page: this.anonymousLinks.listVideos(this.token(), 1, PAGE_SIZE),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ info, page }) => {
          this.info.set(info);
          this.videos.set(page.items ?? []);
          this.totalCount.set(page.totalCount ?? 0);
          this.currentPage = 1;
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.failure.set(toFailure(error));
          this.loading.set(false);
        },
      });
  }

  loadMore(): void {
    if (this.loadingMore() || !this.canLoadMore()) {
      return;
    }
    this.loadingMore.set(true);
    this.loadMoreFailed.set(false);
    const nextPage = this.currentPage + 1;

    this.anonymousLinks
      .listVideos(this.token(), nextPage, PAGE_SIZE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          const known = new Set(this.videos().map((v) => v.videoId));
          const fresh = (page.items ?? []).filter((v) => !known.has(v.videoId));
          this.videos.update((videos) => [...videos, ...fresh]);
          this.totalCount.set(page.totalCount ?? this.totalCount());
          this.currentPage = nextPage;
          this.loadingMore.set(false);
        },
        error: () => {
          this.loadingMore.set(false);
          this.loadMoreFailed.set(true);
        },
      });
  }

  play(video: AnonymousSharedVideo): void {
    this.selected.set(video);
    // Take keyboard and screen reader users to the player that just appeared above the list.
    afterNextRender(
      () => {
        const title = this.playerTitle()?.nativeElement;
        title?.focus();
        title?.scrollIntoView?.({ block: 'start' });
      },
      { injector: this.injector },
    );
  }

  duration(video: AnonymousSharedVideo): string {
    return formatDuration(video.duration);
  }
}

function toFailure(error: unknown): Failure {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 404) {
      return 'unavailable';
    }
    if (error.status === 429) {
      return 'throttled';
    }
  }
  return 'error';
}

/** A .NET TimeSpan (`[d.]hh:mm:ss[.fffffff]`) as `m:ss` or `h:mm:ss`; empty when missing. */
export function formatDuration(duration: string | undefined): string {
  const match = duration?.trim().match(/^(?:(\d+)\.)?(\d+):(\d{2}):(\d{2})(?:\.\d+)?$/);
  if (!match) {
    return duration?.trim() ?? '';
  }
  const [, days = '0', hours, minutes, seconds] = match;
  const totalHours = Number(days) * 24 + Number(hours);
  return totalHours > 0 ? `${totalHours}:${minutes}:${seconds}` : `${Number(minutes)}:${seconds}`;
}
