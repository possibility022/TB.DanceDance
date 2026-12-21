import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';

import { AccessService } from '../../../core/api/access.service';
import { GroupsService } from '../../../core/api/groups.service';
import { VideosService } from '../../../core/api/videos.service';
import { EventModel, VideoInformation } from '../../../core/api/api-models';
import { LongDatePipe } from '../../../shared/format/long-date.pipe';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';
import { Icon } from '../../../shared/ui/icon/icon';

const RECENT_LIMIT = 5;

function recordedTime(video: VideoInformation): number {
  return video.recordedDateTime ? new Date(video.recordedDateTime).getTime() : Number.NaN;
}

function latestDate(videos: readonly VideoInformation[]): Date | null {
  let max: number | null = null;
  for (const video of videos) {
    const time = recordedTime(video);
    if (!Number.isNaN(time) && (max === null || time > max)) {
      max = time;
    }
  }
  return max === null ? null : new Date(max);
}

/** Signed-in overview: library summaries, quick actions, and recent activity. */
@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, LongDatePipe, EmptyState, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.html',
  styles: `
    .dashboard__stat {
      display: flex;
      height: 100%;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      color: inherit;
      transition: box-shadow 140ms ease, border-color 140ms ease;
    }
    .dashboard__stat:hover {
      border-color: var(--bulma-primary);
      box-shadow: var(--app-card-shadow-hover);
    }
    .dashboard__stat:focus-visible {
      border-color: var(--bulma-primary);
      box-shadow: var(--app-card-shadow-hover);
      outline: 2px solid var(--bulma-link);
      outline-offset: 2px;
    }
    @media screen and (max-width: 768px) {
      .dashboard__stat {
        padding: 0.875rem 1rem;
      }
      .dashboard__stat .title {
        font-size: 1.5rem;
      }
    }
    .dashboard__stat-label {
      margin-bottom: 0.25rem;
      color: var(--bulma-text-weak);
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
  `,
})
export class Dashboard {
  private readonly videos = inject(VideosService);
  private readonly groups = inject(GroupsService);
  private readonly access = inject(AccessService);
  private readonly destroyRef = inject(DestroyRef);

  readonly loading = signal(true);
  readonly failed = signal(false);

  private readonly groupVideos = signal<readonly VideoInformation[]>([]);
  private readonly myVideos = signal<readonly VideoInformation[]>([]);
  private readonly events = signal<readonly EventModel[]>([]);

  readonly groupCount = computed(() => this.groupVideos().length);
  readonly myCount = computed(() => this.myVideos().length);
  readonly eventCount = computed(() => this.events().length);

  readonly groupLatest = computed(() => latestDate(this.groupVideos()));
  readonly myLatest = computed(() => latestDate(this.myVideos()));
  /** The date of the most recent event, for the Events tile. */
  readonly eventLatest = computed(() => {
    const times = this.events()
      .map((event) => (event.date ? new Date(event.date).getTime() : NaN))
      .filter((time) => !Number.isNaN(time));
    return times.length > 0 ? new Date(Math.max(...times)) : null;
  });

  readonly recent = computed(() =>
    [...this.groupVideos(), ...this.myVideos()]
      .filter((video) => !Number.isNaN(recordedTime(video)))
      .sort((a, b) => recordedTime(b) - recordedTime(a))
      .slice(0, RECENT_LIMIT),
  );

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);

    forkJoin({
      my: this.videos.getMyVideos(1, RECENT_LIMIT),
      groups: this.groups.getGroupVideos(1, RECENT_LIMIT),
      access: this.access.getMyAccess(),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ my, groups, access }) => {
          this.myVideos.set(my.items ?? []);
          this.groupVideos.set(groups.items ?? []);
          this.events.set(access.assigned?.events ?? []);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }
}
