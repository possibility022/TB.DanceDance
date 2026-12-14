import { signal } from '@angular/core';

import { VideoInformation } from '../../../core/api/api-models';
import { MediaError } from '../media/media-types';

/** Why a recording in a draft may not be used any more. */
export type SourceRefusal = 'not-owner' | 'gone';

/** Few at a time, so that a long edit does not flood the server when it opens. */
const MAX_RUNNING = 4;

/**
 * Asks the server whether the recordings of an edit still belong to the user. A draft can be old:
 * a recording may have been deleted or given to someone else since it was added (FR-001).
 */
export class SourceChecks {
  private readonly current = signal<ReadonlyMap<string, SourceRefusal>>(new Map());
  /** By source id. Checks that could not tell are forgotten, so that they run again. */
  private readonly checks = new Map<string, Promise<void>>();
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  /** Only those that were refused. */
  readonly refused = this.current.asReadonly();

  constructor(private readonly getVideo: (blobId: string) => Promise<VideoInformation>) {}

  /** Checks those of `ids` that are not checked yet, and resolves when all are. Never rejects. */
  async check(ids: readonly string[]): Promise<void> {
    await Promise.all(
      ids.map((id) => {
        let check = this.checks.get(id);
        if (!check) {
          check = this.limited(() => this.checkOne(id));
          this.checks.set(id, check);
        }
        return check;
      }),
    );
  }

  /** For a recording that was just read with its details, which needs no check. */
  markChecked(id: string): void {
    this.checks.set(id, Promise.resolve());
    this.setRefusal(id, null);
  }

  retry(id: string): void {
    this.checks.delete(id);
    this.setRefusal(id, null);
    void this.check([id]);
  }

  private async checkOne(id: string): Promise<void> {
    try {
      const video = await this.getVideo(id);
      this.setRefusal(id, !video.isOwner ? 'not-owner' : video.converted ? null : 'gone');
    } catch (error) {
      if (error instanceof MediaError && error.code === 'not-found') this.setRefusal(id, 'gone');
      // The network or the session failed: preview and export say so, and saving asks again.
      else this.checks.delete(id);
    }
  }

  private async limited(task: () => Promise<void>): Promise<void> {
    if (this.running >= MAX_RUNNING) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.running++;
    try {
      await task();
    } finally {
      this.running--;
      this.waiting.shift()?.();
    }
  }

  private setRefusal(id: string, refusal: SourceRefusal | null): void {
    if ((this.current().get(id) ?? null) === refusal) return;
    const next = new Map(this.current());
    if (refusal) next.set(id, refusal);
    else next.delete(id);
    this.current.set(next);
  }
}
