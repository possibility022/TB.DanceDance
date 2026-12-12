import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { AuthService } from '../../../core/auth/auth.service';
import { DraftError } from '../drafts/draft-database';
import { DraftStore } from '../drafts/draft-store';
import { createProject } from '../model/edits';
import { RecordingPicker } from './recording-picker/recording-picker';
import { addRecordings } from './recordings/add-recordings';
import {
  LoadedRecording,
  RecordingError,
  RecordingLoader,
  RecordingProblem,
  describeProblem,
} from './recordings/recording-loader';

/** The API allows no longer names. */
const MAX_NAME_LENGTH = 100;

/**
 * Starts an edit with the recording in `from`, or lets the user choose. The draft is made only when
 * there is something to edit, so looking around leaves no empty drafts behind.
 */
@Component({
  selector: 'app-new-edit-page',
  imports: [RecordingPicker, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div>
      <h1 class="title">New edit</h1>
      @if (problem(); as message) {
        <div class="notification is-danger is-light" role="alert">{{ message }}</div>
        <div class="buttons">
          @if (signedOut()) {
            <button type="button" class="button" (click)="auth.login()">Sign in</button>
          } @else if (canRetry()) {
            <button type="button" class="button" (click)="start(from())">Try again</button>
          }
          <button type="button" class="button" (click)="choosing.set(true)">
            Choose another recording
          </button>
        </div>
      } @else if (busy()) {
        <p class="mb-3" role="status">Opening the recording…</p>
        <progress
          class="progress is-primary is-small"
          max="100"
          aria-label="Opening the recording"
        ></progress>
      } @else {
        <p class="block">
          Choose one or more of your recordings to cut, slow down, mirror or caption. The originals
          never change.
        </p>
        <div class="buttons">
          <button type="button" class="button" (click)="choosing.set(true)">Add recording</button>
          <a class="button" routerLink="/editor">Go to edits</a>
        </div>
      }
    </div>
    @if (choosing()) {
      <app-recording-picker (added)="create($event)" (closed)="choosing.set(false)" />
    }
  `,
})
export class NewEditPage {
  /** Blob id, bound from the query string. */
  readonly from = input<string>();

  private readonly loader = inject(RecordingLoader);
  private readonly store = inject(DraftStore);
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);

  readonly busy = signal(false);
  readonly problem = signal<string | null>(null);
  readonly signedOut = signal(false);
  readonly canRetry = signal(false);
  readonly choosing = signal(false);
  private readonly leaving = new AbortController();

  constructor() {
    effect(() => {
      const from = this.from();
      untracked(() => void this.start(from));
    });
    inject(DestroyRef).onDestroy(() => this.leaving.abort());
  }

  async start(blobId: string | undefined): Promise<void> {
    this.problem.set(null);
    this.choosing.set(!blobId);
    if (!blobId) return;
    this.busy.set(true);
    try {
      const recording = await this.loader.loadById(blobId, this.leaving.signal);
      if (this.leaving.signal.aborted || blobId !== this.from()) return;
      await this.create([recording]);
    } catch (error) {
      this.fail(error instanceof RecordingError ? error.problem : 'network');
    } finally {
      this.busy.set(false);
    }
  }

  async create(recordings: readonly LoadedRecording[]): Promise<void> {
    const newId = () => crypto.randomUUID();
    const name = recordings[0].source.name.slice(0, MAX_NAME_LENGTH);
    const project = addRecordings(createProject(newId(), name), recordings, newId);
    try {
      await this.store.save(project, { create: true });
    } catch (error) {
      this.failToStore(error);
      return;
    }
    if (this.leaving.signal.aborted) return;
    await this.router.navigate(['/editor', project.id], { replaceUrl: true });
  }

  private fail(problem: RecordingProblem): void {
    this.signedOut.set(problem === 'unauthorized');
    this.canRetry.set(problem === 'network' || problem === 'not-ready');
    this.problem.set(describeProblem(problem));
  }

  private failToStore(error: unknown): void {
    const stored = error instanceof DraftError ? error.reason : 'unavailable';
    // The others cannot happen to a new draft.
    const reason = stored === 'full' || stored === 'signed-out' ? stored : 'unavailable';
    this.signedOut.set(reason === 'signed-out');
    this.canRetry.set(false);
    this.problem.set(
      {
        full: 'This browser has no space left for a new edit. Delete edits you no longer need and try again.',
        'signed-out': describeProblem('unauthorized'),
        unavailable:
          'The edit can’t be stored, because your browser blocks storage for this site, for example in a private window.',
      }[reason],
    );
  }
}
