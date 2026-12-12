import { DOCUMENT, DestroyRef, Injector, Signal, effect, signal, untracked } from '@angular/core';

import { EditorProject } from '../model/project';
import { DraftError, DraftErrorReason } from './draft-database';
import { DraftStore } from './draft-store';

export type DraftStatus = 'saved' | 'saving' | 'unsaved' | 'failed';

// FR-040 allows two seconds in total, so leave some time for the writing itself.
const QUIET_MS = 800;
const LONGEST_WAIT_MS = 1800;

/**
 * Saves one draft while it is being edited. Create it after the draft is loaded or first saved:
 * the project at that moment counts as saved. It stops, with a last save, when `injector` is
 * destroyed.
 */
export class DraftAutosave {
  private readonly currentStatus = signal<DraftStatus>('saved');
  private readonly currentFailure = signal<DraftErrorReason | null>(null);

  /** Stays `failed` until a save succeeds, so that a warning does not flicker during retries. */
  readonly status = this.currentStatus.asReadonly();
  /** Why the last save failed. Null unless the status is `failed`. */
  readonly failure = this.currentFailure.asReadonly();

  private readonly store: DraftStore;
  /** Null when nothing is stored, as after a deletion in another tab. */
  private saved: EditorProject | null;
  private recreate = false;
  private writing = false;
  private queue: Promise<boolean> = Promise.resolve(true);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private firstChangeAt: number | null = null;

  constructor(
    private readonly project: Signal<EditorProject>,
    injector: Injector,
  ) {
    this.store = injector.get(DraftStore);
    this.saved = untracked(project);

    effect(
      () => {
        const project = this.project();
        untracked(() => this.onChange(project));
      },
      { injector },
    );

    const doc = injector.get(DOCUMENT);
    const onVisibilityChange = () => {
      if (doc.visibilityState === 'hidden') void this.flush();
    };
    doc.addEventListener('visibilitychange', onVisibilityChange);
    injector.get(DestroyRef).onDestroy(() => {
      doc.removeEventListener('visibilitychange', onVisibilityChange);
      void this.flush();
    });
  }

  /**
   * Saves now what is not saved yet, also after an earlier failure. False when that failed.
   * Saves run one after another and each takes the newest project, so an old one never wins.
   */
  flush(): Promise<boolean> {
    clearTimeout(this.timer);
    this.queue = this.queue.then(() => this.saveNewest());
    return this.queue;
  }

  /** After a `deleted` failure: stores the draft again, as it is now. */
  keep(): Promise<boolean> {
    this.recreate = true;
    this.saved = null;
    return this.flush();
  }

  private onChange(project: EditorProject): void {
    clearTimeout(this.timer);
    // Undo can bring back exactly what is stored.
    if (project === this.saved && !this.writing) {
      this.markSaved();
      return;
    }
    const now = Date.now();
    this.firstChangeAt ??= now;
    this.setStatus(this.writing ? 'saving' : 'unsaved');
    const wait = Math.min(QUIET_MS, this.firstChangeAt + LONGEST_WAIT_MS - now);
    this.timer = setTimeout(() => void this.flush(), Math.max(0, wait));
  }

  private async saveNewest(): Promise<boolean> {
    const project = untracked(this.project);
    if (project === this.saved) {
      this.markSaved();
      return true;
    }
    this.firstChangeAt = null;
    this.writing = true;
    this.setStatus('saving');
    try {
      await (this.recreate ? this.store.save(project, { create: true }) : this.store.save(project));
    } catch (error) {
      this.currentFailure.set(error instanceof DraftError ? error.reason : 'unavailable');
      this.currentStatus.set('failed');
      return false;
    } finally {
      this.writing = false;
    }
    this.saved = project;
    this.recreate = false;
    this.currentFailure.set(null);
    this.currentStatus.set(untracked(this.project) === project ? 'saved' : 'unsaved');
    return true;
  }

  private markSaved(): void {
    this.firstChangeAt = null;
    this.currentFailure.set(null);
    this.currentStatus.set('saved');
  }

  private setStatus(status: 'saving' | 'unsaved'): void {
    if (untracked(this.currentStatus) !== 'failed') this.currentStatus.set(status);
  }
}
