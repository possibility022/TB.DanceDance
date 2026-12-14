import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { AccessService } from '../../../../core/api/access.service';
import { SharingWithType, VideoInformation } from '../../../../core/api/api-models';
import { EventsService } from '../../../../core/api/events.service';
import { GroupsService } from '../../../../core/api/groups.service';
import { VideosService } from '../../../../core/api/videos.service';
import { LongDatePipe } from '../../../../shared/format/long-date.pipe';
import { PRIVATE_TARGET, UploadTarget, loadUploadTargets } from '../../../upload/upload-targets';
import {
  LoadedRecording,
  RecordingError,
  RecordingLoader,
  describeProblem,
  nameWithoutExtension,
} from '../recordings/recording-loader';
import { EditorDialog } from '../shared/dialog';
import { EditorIcon } from '../shared/icon';
import { RecordingList } from './recording-list';

/** Lets the user choose own recordings, in the order in which they will be added. */
@Component({
  selector: 'app-recording-picker',
  imports: [EditorDialog, EditorIcon, LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './recording-picker.html',
  styleUrl: './recording-picker.scss',
})
export class RecordingPicker {
  readonly added = output<readonly LoadedRecording[]>();
  readonly closed = output<void>();

  private readonly loader = inject(RecordingLoader);
  private readonly videos = inject(VideosService);
  private readonly groups = inject(GroupsService);
  private readonly events = inject(EventsService);
  private readonly lists = new Map<string, RecordingList>();

  /** Recordings are found in the same places as they can be uploaded to. */
  readonly places = signal<readonly UploadTarget[]>([PRIVATE_TARGET]);
  readonly placesFailed = signal(false);
  readonly place = signal(PRIVATE_TARGET);
  readonly list = signal(this.listOf(PRIVATE_TARGET));
  readonly isPrivate = computed(() => this.place().type === SharingWithType.Private);
  readonly search = signal('');
  readonly found = computed(() => {
    const wanted = this.search().trim().toLocaleLowerCase();
    const items = this.list().items();
    return wanted ? items.filter((v) => v.name?.toLocaleLowerCase().includes(wanted)) : items;
  });

  readonly chosen = signal<readonly VideoInformation[]>([]);
  /** How many of the chosen ones are done, or null while nothing is being read. */
  readonly progress = signal<number | null>(null);
  readonly problems = signal<readonly string[]>([]);
  /** Some were added while others failed: closing is then not cancelling. */
  readonly addedSome = signal(false);
  readonly nameWithoutExtension = nameWithoutExtension;

  private readonly reading = new AbortController();

  constructor() {
    void this.list().loadMore();
    loadUploadTargets(inject(AccessService))
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (places) => this.places.set(places),
        error: () => this.placesFailed.set(true),
      });
    inject(DestroyRef).onDestroy(() => {
      this.reading.abort();
      this.list().stop();
    });
  }

  show(key: string): void {
    this.list().stop();
    this.place.set(this.places().find((place) => place.key === key) ?? PRIVATE_TARGET);
    this.list.set(this.listOf(this.place()));
    if (this.list().items().length === 0) void this.list().loadMore();
  }

  /** Counted from 1, or 0 when it is not chosen. */
  orderOf(video: VideoInformation): number {
    return this.chosen().findIndex((v) => v.blobId === video.blobId) + 1;
  }

  toggle(video: VideoInformation): void {
    this.chosen.update((chosen) =>
      this.orderOf(video) > 0
        ? chosen.filter((v) => v.blobId !== video.blobId)
        : [...chosen, video],
    );
  }

  addLabel(): string {
    const count = this.chosen().length;
    return count > 1 ? `Add ${count} recordings` : 'Add recording';
  }

  /** Adds those that can be read. The others stay chosen, with the reason. */
  async add(): Promise<void> {
    if (this.progress() !== null || this.chosen().length === 0) return;
    const loaded: LoadedRecording[] = [];
    const failed: VideoInformation[] = [];
    const problems: string[] = [];
    for (const [index, video] of this.chosen().entries()) {
      this.progress.set(index);
      try {
        loaded.push(await this.loader.load(video, this.reading.signal));
      } catch (error) {
        if (this.reading.signal.aborted) return;
        failed.push(video);
        const problem = error instanceof RecordingError ? error.problem : 'network';
        problems.push(`“${video.name}”: ${describeProblem(problem)}`);
      }
    }
    if (this.reading.signal.aborted) return;
    this.progress.set(null);
    this.chosen.set(failed);
    this.problems.set(problems);
    if (loaded.length > 0) {
      this.addedSome.set(true);
      this.added.emit(loaded);
    }
    if (failed.length === 0) this.closed.emit();
  }

  private listOf({ key, type, sharedWith = '' }: UploadTarget): RecordingList {
    let list = this.lists.get(key);
    if (!list) {
      list = new RecordingList((page, size) => {
        if (type === SharingWithType.Group) {
          return this.groups.getVideosForGroup(sharedWith, page, size);
        }
        return type === SharingWithType.Event
          ? this.events.getEventVideos(sharedWith, page, size)
          : this.videos.getMyVideos(page, size);
      });
      this.lists.set(key, list);
    }
    return list;
  }
}
