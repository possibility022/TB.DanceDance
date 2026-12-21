import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { AccessService } from '../../core/api/access.service';
import { EventsService } from '../../core/api/events.service';
import { EventModel, VideoInformation } from '../../core/api/api-models';
import { LongDatePipe } from '../../shared/format/long-date.pipe';
import { VideoList } from '../../shared/ui/video-list/video-list';
import { UploadDialog } from '../upload/upload-dialog';
import { Modal } from '../../shared/ui/modal/modal';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { Icon } from '../../shared/ui/icon/icon';

interface EventSeasonGroup {
  readonly key: string;
  readonly label: string;
  readonly events: readonly EventModel[];
}

type Season = 'Winter' | 'Spring' | 'Summer' | 'Autumn';

const VIDEOS_PAGE_SIZE = 20;

@Component({
  selector: 'app-events',
  imports: [ReactiveFormsModule, RouterLink, LongDatePipe, VideoList, UploadDialog, Modal, EmptyState, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './events.html',
  styles: `
    .events-page__section-label {
      margin: 0 0 0.5rem;
      color: var(--bulma-text-weak);
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }

    .events-page__event-button {
      width: 100%;
      gap: 0.75rem;
      padding-block: 0.75rem;
      border-inline: 0;
      border-top: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    .events-page__event-button:hover {
      background-color: var(--bulma-scheme-main-bis);
    }
  `,
})
export class Events {
  private readonly access = inject(AccessService);
  private readonly events = inject(EventsService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly eventHeading = viewChild<ElementRef<HTMLElement>>('eventHeading');
  private readonly listHeading = viewChild<ElementRef<HTMLElement>>('listHeading');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /**
   * The selected event, carried in the URL (`/events?eventId=…`) so that the
   * detail view is its own history entry — browser Back returns to the list.
   * Bound from the query param via withComponentInputBinding().
   */
  readonly eventId = input<string>('');
  /** The URL state we've already applied, so we don't reload on echoes. */
  private syncedEventId = '';

  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly items = signal<readonly EventModel[]>([]);
  readonly eventSeasonGroups = computed(() => groupEventsBySeason(this.items()));

  readonly selected = signal<EventModel | null>(null);
  readonly videos = signal<readonly VideoInformation[]>([]);
  readonly videosLoading = signal(false);
  readonly videosFailed = signal(false);
  readonly videosLoadingMore = signal(false);
  readonly videosCanLoadMore = signal(false);
  private currentVideosPage = 0;

  readonly uploadModalOpen = signal(false);
  readonly uploadTargetKey = computed(() => {
    const event = this.selected();
    return event?.id ? `e:${event.id}` : undefined;
  });

  readonly creating = signal(false);
  readonly createModalOpen = signal(false);
  readonly createFailed = signal(false);
  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(200)]],
    date: ['', [Validators.required]],
  });

  constructor() {
    this.load();
    // Drive the detail view from the URL so browser Back/Forward and deep links
    // work. Reacts to the bound query param and to events finishing loading.
    effect(() => {
      this.applyEventIdFromUrl(this.eventId(), this.items());
    });
  }

  private applyEventIdFromUrl(id: string, events: readonly EventModel[]): void {
    if (id === this.syncedEventId) {
      return;
    }
    if (!id) {
      this.resetDetail();
      return;
    }
    const event = events.find((candidate) => candidate.id === id);
    // If the events aren't loaded yet, this effect re-runs once they are.
    if (event) {
      this.loadDetail(event);
    }
  }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.fetch();
  }

  /** Re-reads the events without swapping the list for the progress bar, so the page doesn't jump. */
  private fetch(): void {
    this.access
      .getMyAccess()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.items.set(response.assigned?.events ?? []);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  /** User picked an event from the list: render it and push a history entry. */
  select(event: EventModel): void {
    this.loadDetail(event);
    // The event's name becomes the page heading; take keyboard and screen reader users there.
    afterNextRender(() => this.eventHeading()?.nativeElement.focus(), { injector: this.injector });
    if (event.id) {
      this.router.navigate(['/events'], { queryParams: { eventId: event.id } });
    }
  }

  private loadDetail(event: EventModel): void {
    this.syncedEventId = event.id ?? '';
    this.selected.set(event);
    if (!event.id) {
      return;
    }
    this.videosLoading.set(true);
    this.videosFailed.set(false);
    this.videos.set([]);
    this.videosLoadingMore.set(false);
    this.videosCanLoadMore.set(false);
    this.currentVideosPage = 0;

    this.events
      .getEventVideos(event.id, 1, VIDEOS_PAGE_SIZE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const items = response.items ?? [];
          this.videos.set(items);
          this.currentVideosPage = 1;
          this.videosCanLoadMore.set(items.length < (response.totalCount ?? 0));
          this.videosLoading.set(false);
        },
        error: () => {
          this.videosFailed.set(true);
          this.videosLoading.set(false);
        },
      });
  }

  loadMoreVideos(): void {
    const event = this.selected();
    if (!event?.id || this.videosLoadingMore() || !this.videosCanLoadMore()) {
      return;
    }

    this.videosLoadingMore.set(true);
    const nextPage = this.currentVideosPage + 1;

    this.events
      .getEventVideos(event.id, nextPage, VIDEOS_PAGE_SIZE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const items = [...this.videos(), ...(response.items ?? [])];
          this.videos.set(items);
          this.currentVideosPage = nextPage;
          this.videosCanLoadMore.set(items.length < (response.totalCount ?? 0));
          this.videosLoadingMore.set(false);
        },
        error: () => {
          this.videosLoadingMore.set(false);
        },
      });
  }

  /** "All events" button: clear the URL so it lands on the list. */
  clearSelection(): void {
    const leftId = this.selected()?.id ?? null;
    this.resetDetail();
    this.router.navigate(['/events'], { queryParams: {} });
    // Back on the list: put focus on the event just left, so keyboard users keep their place.
    afterNextRender(
      () => {
        const button = leftId
          ? this.host.nativeElement.querySelector<HTMLElement>(`[data-event-id="${leftId.replace(/"/g, '')}"]`)
          : null;
        (button ?? this.listHeading()?.nativeElement)?.focus();
      },
      { injector: this.injector },
    );
  }

  private resetDetail(): void {
    this.syncedEventId = '';
    this.uploadModalOpen.set(false);
    this.selected.set(null);
    this.videos.set([]);
    this.videosLoading.set(false);
    this.videosFailed.set(false);
    this.videosLoadingMore.set(false);
    this.videosCanLoadMore.set(false);
    this.currentVideosPage = 0;
  }

  openUploadDialog(): void {
    this.uploadModalOpen.set(true);
  }

  closeUploadDialog(): void {
    this.uploadModalOpen.set(false);
  }

  openCreateModal(): void {
    this.createFailed.set(false);
    this.createModalOpen.set(true);
  }

  closeCreateModal(): void {
    if (this.creating()) {
      return;
    }
    this.createFailed.set(false);
    this.createModalOpen.set(false);
    this.form.reset({ name: '', date: '' });
  }

  createEvent(): void {
    if (this.form.invalid || this.creating()) {
      return;
    }
    const { name, date } = this.form.getRawValue();
    const trimmedName = name.trim();
    if (!trimmedName) {
      this.form.controls.name.setErrors({ required: true });
      return;
    }

    this.creating.set(true);
    this.createFailed.set(false);

    this.events
      .createEvent({ event: { name: trimmedName, date: new Date(date) } })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.creating.set(false);
          this.createModalOpen.set(false);
          this.form.reset({ name: '', date: '' });
          this.fetch();
        },
        error: () => {
          this.createFailed.set(true);
          this.creating.set(false);
        },
      });
  }
}

function dateValue(value: Date | string | number | undefined): number {
  if (!value) {
    return 0;
  }
  return new Date(value).getTime();
}

function groupEventsBySeason(events: readonly EventModel[]): readonly EventSeasonGroup[] {
  const groups = new Map<
    string,
    { label: string; newestEventDate: number; events: EventModel[] }
  >();

  for (const event of events) {
    if (!event.date) {
      continue;
    }
    const date = toDate(event.date);
    const year = date.getFullYear();
    const season = seasonForMonth(date.getMonth());
    const key = `${year}-${season}`;
    const eventDate = date.getTime();
    const group = groups.get(key);

    if (group) {
      group.events.push(event);
      group.newestEventDate = Math.max(group.newestEventDate, eventDate);
    } else {
      groups.set(key, {
        label: `${year} ${season}`,
        newestEventDate: eventDate,
        events: [event],
      });
    }
  }

  return [...groups.entries()]
    .map(([key, group]) => ({
      key,
      label: group.label,
      newestEventDate: group.newestEventDate,
      events: group.events.sort((a, b) => dateValue(b.date) - dateValue(a.date)),
    }))
    .sort((a, b) => b.newestEventDate - a.newestEventDate)
    .map(({ key, label, events }) => ({ key, label, events }));
}

function toDate(value: Date | string | number | undefined): Date {
  return value ? new Date(value) : new Date(0);
}

function seasonForMonth(month: number): Season {
  if (month >= 2 && month <= 4) {
    return 'Spring';
  }
  if (month >= 5 && month <= 7) {
    return 'Summer';
  }
  if (month >= 8 && month <= 10) {
    return 'Autumn';
  }
  return 'Winter';
}
