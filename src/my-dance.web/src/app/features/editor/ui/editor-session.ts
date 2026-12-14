import {
  DestroyRef,
  Injectable,
  InjectionToken,
  Injector,
  computed,
  inject,
  signal,
} from '@angular/core';

import { AuthService } from '../../../core/auth/auth.service';
import { DraftAutosave } from '../drafts/draft-autosave';
import { ExportSupport, checkExportSupport } from '../export/support';
import {
  ClipPatch,
  TIME_TOLERANCE,
  TrimPatch,
  duplicateClip,
  moveClip,
  removeClip,
  removeSourceAndClips,
  splitClip,
  trimClip,
  updateClip,
} from '../model/edits';
import { ProjectHistory } from '../model/history';
import { EditorProject, MIN_CLIP_SECONDS } from '../model/project';
import { frameDuration, layout, locate } from '../model/timeline';
import { RecordingAccess } from '../recording-access';
import { PREVIEW_FACTORY } from './preview-factory';
import { addRecordings } from './recordings/add-recordings';
import { LoadedRecording } from './recordings/recording-loader';
import { SourceChecks, SourceRefusal } from './source-checks';

export const OPENED_DRAFT = new InjectionToken<EditorProject>('OPENED_DRAFT');

export type EditorDialogName = 'recordings' | 'save' | 'help';

/** A drag in the timeline. While there is one, the keyboard can only cancel it. */
export interface ActiveDrag {
  cancel(): void;
}

/**
 * One open edit: its state and everything that can be done with it. Lives in an injector made for
 * the draft, and saves and cleans up when that is destroyed.
 */
@Injectable()
export class EditorSession {
  private readonly history = new ProjectHistory(inject(OPENED_DRAFT));
  private readonly autosave = new DraftAutosave(this.history.project, inject(Injector));
  private readonly auth = inject(AuthService);
  private readonly preview = inject(PREVIEW_FACTORY)();
  private readonly access = inject(RecordingAccess);
  private readonly sourceChecks = new SourceChecks((id) => this.access.getVideo(id));

  readonly project = this.history.project;
  readonly canUndo = this.history.canUndo;
  readonly canRedo = this.history.canRedo;
  readonly saveStatus = this.autosave.status;
  readonly saveFailure = this.autosave.failure;
  readonly player = this.preview.player;
  readonly thumbnails = this.preview.thumbnails;
  /** Recordings of the edit that the user may no longer use, by source id. */
  readonly refusedSources = computed(() => {
    const refused = this.sourceChecks.refused();
    const sources = this.project().sources.filter((source) => refused.has(source.id));
    return new Map(sources.map((source) => [source.id, refused.get(source.id)!] as const));
  });

  readonly entries = computed(() => layout(this.project()));
  readonly duration = computed(() => this.entries().at(-1)?.end ?? 0);

  private readonly selectedId = signal<string | null>(null);
  readonly selected = computed(
    () => this.entries().find((entry) => entry.clip.id === this.selectedId()) ?? null,
  );

  readonly dialog = signal<EditorDialogName | null>(null);
  /** Null until it is known. */
  readonly exportSupport = signal<ExportSupport | null>(null);
  /** Read out by screen readers. */
  readonly announcement = signal('');
  readonly activeDrag = signal<ActiveDrag | null>(null);
  /** While a video is made, which needs the computer for itself. */
  readonly exporting = signal(false);

  private readonly playhead = computed(() => locate(this.project(), this.player.time()));
  readonly canSplit = computed(() => {
    const at = this.playhead();
    const shortest = MIN_CLIP_SECONDS - TIME_TOLERANCE;
    return (
      at !== null &&
      at.sourceTime - at.entry.clip.in >= shortest &&
      at.entry.clip.out - at.sourceTime >= shortest
    );
  });

  /** The playhead's time in the footage of the selected clip, or null when it is elsewhere. */
  readonly playheadInSelected = computed(() => {
    const selected = this.selected();
    const time = this.player.time();
    if (!selected || time < selected.start - 1e-6 || time > selected.end + 1e-6) return null;
    const offset = (time - selected.start) * selected.clip.speed;
    return Math.min(selected.clip.out, Math.max(selected.clip.in, selected.clip.in + offset));
  });

  constructor() {
    this.player.setProject(this.project());
    this.select(this.project().clips.at(0)?.id ?? null);
    void checkExportSupport().then((support) => this.exportSupport.set(support));
    // The edit opens at once; problems show up when the answers arrive.
    void this.checkSources();
    inject(DestroyRef).onDestroy(() => {
      this.player.destroy();
      this.thumbnails.destroy();
    });
  }

  // --- Changing the edit ---

  /** Calls with the same group become one undo step, until `endGroup`. */
  apply(project: EditorProject, group?: string): void {
    if (project === this.project()) return;
    this.history.apply(project, { group });
    this.showProject();
  }

  endGroup(): void {
    this.history.endGroup();
  }

  /** For a drag that is given up: takes back everything since it began. */
  cancelGroup(): void {
    const before = this.project();
    this.history.cancelGroup();
    if (this.project() === before) return;
    this.showProject();
    this.announce('Change cancelled');
  }

  undo(): void {
    if (!this.canUndo()) return;
    this.history.undo();
    this.showProject();
    this.keepSelection();
    this.announce('Undone');
  }

  redo(): void {
    if (!this.canRedo()) return;
    this.history.redo();
    this.showProject();
    this.keepSelection();
    this.announce('Redone');
  }

  updateClip(clipId: string, patch: ClipPatch, group?: string): void {
    this.apply(updateClip(this.project(), clipId, patch), group && `${clipId} ${group}`);
  }

  trimClip(clipId: string, patch: TrimPatch, group?: string): void {
    this.apply(trimClip(this.project(), clipId, patch), group && `${clipId} ${group}`);
  }

  /** Cuts the clip under the playhead, whichever clip is selected. */
  split(): void {
    const at = this.playhead();
    if (!at || !this.canSplit()) {
      this.announce('Nothing to split here. Move the playhead inside a clip.');
      return;
    }
    this.apply(splitClip(this.project(), at.entry.clip.id, at.sourceTime, newId));
    this.select(this.project().clips[at.entry.index + 1].id);
    this.announce('Clip split');
  }

  duplicate(): void {
    const selected = this.selected();
    if (!selected) return;
    const isShown = this.playheadInSelected() !== null;
    this.apply(duplicateClip(this.project(), selected.clip.id, newId));
    this.select(this.project().clips[selected.index + 1].id);
    // Into the copy, so that the next changes can be seen. The picture stays the same.
    this.seek(isShown ? this.player.time() + selected.end - selected.start : selected.end);
    this.announce('Clip duplicated');
  }

  deleteSelected(): void {
    const selected = this.selected();
    if (!selected) return;
    this.apply(removeClip(this.project(), selected.clip.id));
    const left = this.project().clips;
    this.select((left[selected.index] ?? left.at(-1))?.id ?? null);
    this.announce(`Clip deleted. ${countClips(left.length)} left`);
  }

  moveSelected(by: -1 | 1): void {
    const selected = this.selected();
    if (selected) this.moveTo(selected.clip.id, selected.index + by);
  }

  moveTo(clipId: string, index: number): void {
    const before = this.project();
    this.apply(moveClip(before, clipId, index));
    if (this.project() === before) return;
    const place = this.project().clips.findIndex((clip) => clip.id === clipId) + 1;
    this.announce(`Clip moved to place ${place} of ${this.project().clips.length}`);
  }

  addRecordings(recordings: readonly LoadedRecording[]): void {
    // Their details were just read, owner included.
    for (const { source } of recordings) this.sourceChecks.markChecked(source.id);
    const firstNew = this.project().clips.length;
    this.apply(addRecordings(this.project(), recordings, newId));
    const entry = this.entries().at(firstNew);
    if (!entry) return;
    this.select(entry.clip.id);
    this.seek(entry.start);
    this.announce(`${countClips(this.project().clips.length - firstNew)} added`);
  }

  /** Asks about recordings not checked yet. Saving waits for this. */
  async checkSources(): Promise<ReadonlyMap<string, SourceRefusal>> {
    await this.sourceChecks.check(this.project().sources.map((source) => source.id));
    return this.refusedSources();
  }

  recheckSource(sourceId: string): void {
    this.sourceChecks.retry(sourceId);
  }

  removeSource(sourceId: string): void {
    this.apply(removeSourceAndClips(this.project(), sourceId));
    this.keepSelection();
    this.announce(`Clips removed. ${countClips(this.project().clips.length)} left`);
  }

  // --- Selection and playback ---

  select(clipId: string | null): void {
    this.selectedId.set(clipId);
  }

  togglePlay(): void {
    if (this.player.playing()) {
      this.player.pause();
      return;
    }
    if (this.duration() > 0) void this.player.play();
  }

  seek(time: number): void {
    this.player.showSourceMoment(null);
    this.player.seek(Math.min(this.duration(), Math.max(0, time)));
  }

  /** Stops first, so that the picture stays where the step ended. */
  stepBy(seconds: number): void {
    this.player.pause();
    this.seek(this.player.time() + seconds);
  }

  stepFrames(frames: number): void {
    this.stepBy(frames * frameDuration(this.project().output));
  }

  // --- Around the edit ---

  openDialog(name: EditorDialogName): void {
    this.player.pause();
    this.dialog.set(name);
  }

  closeDialog(): void {
    this.dialog.set(null);
  }

  announce(text: string): void {
    // The same text twice would not be read again.
    this.announcement.update((last) => (last === text ? `${text} ` : text));
  }

  /** Saves the draft now. False when that failed. */
  flush(): Promise<boolean> {
    return this.autosave.flush();
  }

  /** After the draft was deleted in another tab: stores it again. */
  keepDraft(): Promise<boolean> {
    return this.autosave.keep();
  }

  async signIn(): Promise<void> {
    await this.flush();
    this.auth.login();
  }

  // The player must know the new length before anything seeks in it.
  private showProject(): void {
    this.player.setProject(this.project());
  }

  /** Undo can take away the selected clip; the one under the playhead is the next best. */
  private keepSelection(): void {
    if (!this.selected()) this.select(this.playhead()?.entry.clip.id ?? null);
  }
}

function newId(): string {
  return crypto.randomUUID();
}

function countClips(count: number): string {
  return count === 1 ? '1 clip' : `${count} clips`;
}
