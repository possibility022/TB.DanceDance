import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  untracked,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ViewportScroller } from '@angular/common';
import { Observable, forkJoin, map } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { CommentsService } from '../../core/api/comments.service';
import { GroupsService } from '../../core/api/groups.service';
import { EventsService } from '../../core/api/events.service';
import { CompetitionsService } from '../../core/api/competitions.service';
import { VideosService } from '../../core/api/videos.service';
import { CommentResponse, VideoInformation } from '../../core/api/api-models';
import { CommentEdit, CommentReport, CommentsSection } from '../comments/comments-section';
import { LongDatePipe } from '../../shared/format/long-date.pipe';
import { VideoList } from '../../shared/ui/video-list/video-list';
import { PracticePlayer } from './practice-player/practice-player';
import { DurationPipe } from '../../shared/format/duration.pipe';
import { ConfirmService } from '../../shared/ui/confirm/confirm.service';

export type SidebarTab = 'comments' | 'recordings';

const COMMENTS_PAGE_SIZE = 20;
const SIBLINGS_PAGE_SIZE = 100;

@Component({
  selector: 'app-video-player',
  imports: [RouterLink, LongDatePipe, CommentsSection, VideoList, PracticePlayer, DurationPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './video-player.html',
  styles: `
    /* The page is full width for the player; everything else keeps the margin of a section. */
    /* Lines the text up with the navbar: Bulma's container, plus a margin on small screens. */
    .gutter {
      box-sizing: border-box;
      padding-inline: 1.5rem;
    }
    @media screen and (min-width: 1024px) {
      .gutter {
        padding-inline: 0;
      }
    }
    header.gutter {
      margin-top: 1.5rem;
      margin-bottom: 1.5rem;
    }
    .video-player__heading {
      flex: 1 1 20rem;
      min-width: 0;
    }
    .below {
      padding-bottom: 3rem;
    }
  `,
})
export class VideoPlayer {
  /** Bound from the route `:blobId` param via withComponentInputBinding(). */
  readonly blobId = input.required<string>();
  /** Optional scope (query params) — drives the sibling "playlist". */
  readonly groupId = input<string>('');
  readonly eventId = input<string>('');
  readonly competitionId = input<string>('');

  private readonly videos = inject(VideosService);
  private readonly groups = inject(GroupsService);
  private readonly events = inject(EventsService);
  private readonly competitions = inject(CompetitionsService);
  private readonly comments = inject(CommentsService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  private readonly confirmService = inject(ConfirmService);
  private readonly viewport = inject(ViewportScroller);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly info = signal<VideoInformation | null>(null);
  readonly streamUrl = signal<string | null>(null);

  readonly commentList = signal<readonly CommentResponse[]>([]);
  readonly loadingMoreComments = signal(false);
  readonly canLoadMoreComments = signal(false);
  private currentCommentsPage = 0;
  private readonly videoId = signal<string | null>(null);
  /** The practice options are open: only the header and the player stay, so nothing pulls the page away. */
  readonly playerOptionsOpen = signal(false);
  /** Only while there is a player to close them again: a recording without one shows everything. */
  readonly focusMode = computed(() => this.playerOptionsOpen() && !!this.streamUrl());
  private savedScroll: number | null = null;

  readonly siblings = signal<readonly VideoInformation[]>([]);
  readonly posterUrl = computed(() => this.info()?.thumbnailUrl ?? null);
  /** Which scope is currently driving the sibling "playlist" tab label. */
  readonly siblingScope = computed<'group' | 'event' | 'competition'>(() =>
    this.groupId() ? 'group' : this.eventId() ? 'event' : 'competition',
  );

  readonly editingName = signal(false);
  readonly nameDraft = signal('');
  readonly renaming = signal(false);
  readonly deleting = signal(false);

  /** User-selected tab. Reads through `activeTab` to guard against stale `recordings` state when no siblings are loaded. */
  private readonly tabChoice = signal<SidebarTab>('recordings');
  readonly activeTab = computed<SidebarTab>(() =>
    this.tabChoice() === 'recordings' && this.siblings().length === 0 ? 'comments' : this.tabChoice(),
  );

  setTab(tab: SidebarTab): void {
    this.tabChoice.set(tab);
  }

  constructor() {
    // Reload when the recording changes (incl. navigating between siblings,
    // which reuses this component instance).
    effect(() => {
      this.blobId();
      this.load();
      // The component is reused when switching between siblings, so the router
      // doesn't reset scroll. Bring the player back into view at the top.
      this.viewport.scrollToPosition([0, 0]);
    });
    // The page below the player goes away and comes back: the person returns to where they were.
    effect(() => {
      const on = this.focusMode();
      untracked(() => {
        const win = this.doc.defaultView;
        if (!win) return;
        if (on) {
          this.savedScroll = win.scrollY;
        } else if (this.savedScroll !== null) {
          const top = this.savedScroll;
          this.savedScroll = null;
          afterNextRender(() => win.scrollTo({ top }), { injector: this.injector });
        }
      });
    });
    effect(() => {
      this.groupId();
      this.eventId();
      this.competitionId();
      this.loadSiblings();
    });
  }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.streamUrl.set(null);
    // The player that had them open is gone.
    this.playerOptionsOpen.set(false);

    forkJoin({
      info: this.videos.getVideo(this.blobId()),
      token: this.auth.getAccessToken(),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ info, token }) => {
          const video = info.videoInformation ?? null;
          this.info.set(video);
          if (video?.converted && video.blobId) {
            this.streamUrl.set(this.videos.streamUrl(video.blobId, token));
          }
          this.loading.set(false);

          const videoId = video?.videoId ?? null;
          this.videoId.set(videoId);
          if (videoId) {
            this.loadComments(videoId);
          }
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  private loadSiblings(): void {
    const request$ = this.groupId()
      ? this.groups
          .getVideosForGroup(this.groupId(), 1, SIBLINGS_PAGE_SIZE)
          .pipe(map((response) => response.items ?? []))
      : this.eventId()
        ? this.events
            .getEventVideos(this.eventId(), 1, SIBLINGS_PAGE_SIZE)
            .pipe(map((response) => response.items ?? []))
        : this.competitionId()
          ? this.competitions
              .getCompetition(this.competitionId())
              .pipe(map((response) => response.videos ?? []))
          : null;
    if (!request$) {
      this.siblings.set([]);
      return;
    }
    request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (items) => this.siblings.set(items),
      error: () => this.siblings.set([]),
    });
  }

  startRename(): void {
    this.nameDraft.set(this.info()?.name ?? '');
    this.editingName.set(true);
  }

  cancelRename(): void {
    this.editingName.set(false);
  }

  saveRename(): void {
    const videoId = this.info()?.videoId;
    const name = this.nameDraft().trim();
    if (!videoId || !name || this.renaming()) {
      return;
    }
    this.renaming.set(true);
    this.videos
      .renameVideo(videoId, { newName: name })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.info.update((video) => (video ? { ...video, name } : video));
          this.renaming.set(false);
          this.editingName.set(false);
        },
        error: () => this.renaming.set(false),
      });
  }

  async deleteVideo(): Promise<void> {
    const video = this.info();
    const videoId = video?.videoId;
    if (!videoId || this.deleting()) {
      return;
    }

    const name = video?.name || 'this recording';
    const confirmed = await this.confirmService.confirm({
      title: 'Delete recording?',
      message: `Delete “${name}”? This permanently removes the recording, its comments and any shared links.`,
      confirmLabel: 'Delete recording',
      danger: true,
    });
    if (!confirmed || this.deleting()) {
      return;
    }

    this.deleting.set(true);
    this.videos
      .deleteVideo(videoId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.deleting.set(false);
          // The recording is gone — leave the player and return to the library.
          this.router.navigate(['/videos/my']);
        },
        error: () => this.deleting.set(false),
      });
  }

  private loadComments(videoId: string): void {
    this.comments
      .getCommentsForVideo(videoId, 1, COMMENTS_PAGE_SIZE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const items = response.items ?? [];
          this.commentList.set(items);
          this.currentCommentsPage = 1;
          this.canLoadMoreComments.set(items.length < (response.totalCount ?? 0));
        },
        // Comments are non-critical; leave the list empty on failure.
        error: () => {
          this.commentList.set([]);
          this.canLoadMoreComments.set(false);
        },
      });
  }

  loadMoreComments(): void {
    const videoId = this.videoId();
    if (!videoId || this.loadingMoreComments() || !this.canLoadMoreComments()) {
      return;
    }

    this.loadingMoreComments.set(true);
    const nextPage = this.currentCommentsPage + 1;

    this.comments
      .getCommentsForVideo(videoId, nextPage, COMMENTS_PAGE_SIZE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const items = [...this.commentList(), ...(response.items ?? [])];
          this.commentList.set(items);
          this.currentCommentsPage = nextPage;
          this.canLoadMoreComments.set(items.length < (response.totalCount ?? 0));
          this.loadingMoreComments.set(false);
        },
        error: () => this.loadingMoreComments.set(false),
      });
  }

  /** Refetches everything currently shown (rather than collapsing back to page 1) so a mutation doesn't hide already-loaded comments. */
  private reloadLoadedComments(videoId: string): void {
    const pageSize = this.currentCommentsPage * COMMENTS_PAGE_SIZE;

    this.comments
      .getCommentsForVideo(videoId, 1, pageSize)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const items = response.items ?? [];
          this.commentList.set(items);
          this.canLoadMoreComments.set(items.length < (response.totalCount ?? 0));
        },
        error: () => this.commentList.set([]),
      });
  }

  private afterMutation(action$: Observable<void>): void {
    action$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        const videoId = this.videoId();
        if (videoId) {
          this.reloadLoadedComments(videoId);
        }
      },
    });
  }

  onSaveEdit({ commentId, content }: CommentEdit): void {
    this.afterMutation(this.comments.updateComment(commentId, { content }));
  }

  onRemove(commentId: string): void {
    this.afterMutation(this.comments.deleteComment(commentId));
  }

  onHide(commentId: string): void {
    this.afterMutation(this.comments.hideComment(commentId));
  }

  onUnhide(commentId: string): void {
    this.afterMutation(this.comments.unhideComment(commentId));
  }

  onReport({ commentId, reason }: CommentReport): void {
    this.afterMutation(this.comments.reportComment(commentId, { reason }));
  }
}
