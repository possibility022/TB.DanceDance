import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { VideosService } from '../../core/api/videos.service';
import { CompetitionsService } from '../../core/api/competitions.service';
import { CompetitionSummaryResponse, VideoInformation } from '../../core/api/api-models';
import { VideoList } from '../../shared/ui/video-list/video-list';
import { LongDatePipe } from '../../shared/format/long-date.pipe';
import { ShareDialog } from '../sharing/share-dialog';
import { TransferDialog } from '../transfers/transfer-dialog';
import { ConfirmService } from '../../shared/ui/confirm/confirm.service';

const PAGE_SIZE = 20;
const COMPETITIONS_PREVIEW_COUNT = 5;

@Component({
  selector: 'app-my-videos',
  imports: [RouterLink, LongDatePipe, VideoList, ShareDialog, TransferDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './my-videos.html',
})
export class MyVideos {
  private readonly videos = inject(VideosService);
  private readonly competitions = inject(CompetitionsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly confirmService = inject(ConfirmService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly items = signal<readonly VideoInformation[]>([]);
  private readonly deletingId = signal<string | null>(null);

  readonly loadingMore = signal(false);
  readonly canLoadMore = signal(false);
  private currentPage = 0;

  readonly shareTarget = signal<VideoInformation | null>(null);
  readonly shareOpen = signal(false);

  readonly transferTarget = signal<VideoInformation | null>(null);
  readonly transferOpen = signal(false);

  readonly competitionsLoading = signal(true);
  readonly latestCompetitions = signal<readonly CompetitionSummaryResponse[]>([]);

  constructor() {
    this.load();
    this.loadCompetitions();
  }

  loadCompetitions(): void {
    this.competitionsLoading.set(true);
    this.competitions
      .getMyCompetitions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.latestCompetitions.set(
            (response.competitions ?? []).slice(0, COMPETITIONS_PREVIEW_COUNT),
          );
          this.competitionsLoading.set(false);
        },
        error: () => this.competitionsLoading.set(false),
      });
  }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);

    this.videos
      .getMyVideos(1, PAGE_SIZE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const items = response.items ?? [];
          this.items.set(items);
          this.currentPage = 1;
          this.canLoadMore.set(items.length < (response.totalCount ?? 0));
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  loadMore(): void {
    if (this.loadingMore() || !this.canLoadMore()) {
      return;
    }

    this.loadingMore.set(true);
    const nextPage = this.currentPage + 1;

    this.videos
      .getMyVideos(nextPage, PAGE_SIZE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const items = [...this.items(), ...(response.items ?? [])];
          this.items.set(items);
          this.currentPage = nextPage;
          this.canLoadMore.set(items.length < (response.totalCount ?? 0));
          this.loadingMore.set(false);
        },
        error: () => {
          this.loadingMore.set(false);
        },
      });
  }

  openShare(video: VideoInformation): void {
    this.shareTarget.set(video);
    this.shareOpen.set(true);
  }

  closeShare(): void {
    this.shareOpen.set(false);
  }

  openTransfer(video: VideoInformation): void {
    this.transferTarget.set(video);
    this.transferOpen.set(true);
  }

  closeTransfer(): void {
    this.transferOpen.set(false);
  }

  async onDelete(video: VideoInformation): Promise<void> {
    const videoId = video.videoId;
    if (!videoId || this.deletingId() === videoId) {
      return;
    }

    const name = video.name || 'this recording';
    const confirmed = await this.confirmService.confirm({
      title: 'Delete recording?',
      message: `Delete “${name}”? This permanently removes the recording, its comments and any shared links.`,
      confirmLabel: 'Delete recording',
      danger: true,
    });
    if (!confirmed || this.deletingId() === videoId) {
      return;
    }

    this.deletingId.set(videoId);
    this.videos
      .deleteVideo(videoId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          const next = this.focusAfterDelete(videoId);
          this.items.update((items) => items.filter((v) => v.videoId !== videoId));
          this.deletingId.set(null);
          // The card, and the More button that had the focus, are gone.
          afterNextRender(() => (next?.isConnected ? next : this.heading())?.focus(), {
            injector: this.injector,
          });
        },
        error: () => this.deletingId.set(null),
      });
  }

  /** The card after the deleted one, else the one before: its Watch link, or its first control. */
  private focusAfterDelete(videoId: string): HTMLElement | null {
    const cards = [...this.host.nativeElement.querySelectorAll<HTMLElement>('app-video-card')];
    const index = cards.findIndex((card) => card.querySelector(`[id="video-card-${videoId}"]`));
    if (index === -1) {
      return null;
    }
    const card = cards[index + 1] ?? cards[index - 1];
    return (
      card?.querySelector<HTMLElement>('.video-card__watch') ??
      card?.querySelector<HTMLElement>('a[href], button') ??
      null
    );
  }

  private heading(): HTMLElement | null {
    return this.host.nativeElement.querySelector<HTMLElement>('h1');
  }
}
