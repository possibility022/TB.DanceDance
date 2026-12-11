import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';

import { VideoInformation } from '../../../../core/api/api-models';
import { GroupsService } from '../../../../core/api/groups.service';
import { VideosService } from '../../../../core/api/videos.service';
import { LongDatePipe } from '../../../../shared/format/long-date.pipe';
import {
  LoadedRecording,
  RecordingError,
  RecordingLoader,
  describeProblem,
  nameWithoutExtension,
} from '../recordings/recording-loader';
import { Choice } from '../shared/choice';
import { EditorDialog } from '../shared/dialog';
import { EditorIcon } from '../shared/icon';
import { RecordingList } from './recording-list';

type Place = 'private' | 'groups';

/** Lets the user choose own recordings, in the order in which they will be added. */
@Component({
  selector: 'app-recording-picker',
  imports: [Choice, EditorDialog, EditorIcon, LongDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './recording-picker.html',
  styleUrl: './recording-picker.scss',
})
export class RecordingPicker {
  readonly added = output<readonly LoadedRecording[]>();
  readonly closed = output<void>();

  private readonly loader = inject(RecordingLoader);
  private readonly lists: Record<Place, RecordingList>;

  readonly places = [
    { value: 'private' as Place, label: 'My recordings' },
    { value: 'groups' as Place, label: 'My recordings in groups' },
  ];
  readonly place = signal<Place>('private');
  readonly list = computed(() => this.lists[this.place()]);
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
  readonly nameWithoutExtension = nameWithoutExtension;

  private readonly reading = new AbortController();

  constructor() {
    const videos = inject(VideosService);
    const groups = inject(GroupsService);
    this.lists = {
      private: new RecordingList((page, size) => videos.getMyVideos(page, size)),
      groups: new RecordingList((page, size) => groups.getGroupVideos(page, size)),
    };
    this.show('private');
    inject(DestroyRef).onDestroy(() => this.reading.abort());
  }

  show(place: Place): void {
    this.place.set(place);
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
    if (loaded.length > 0) this.added.emit(loaded);
    if (failed.length === 0) this.closed.emit();
  }
}
