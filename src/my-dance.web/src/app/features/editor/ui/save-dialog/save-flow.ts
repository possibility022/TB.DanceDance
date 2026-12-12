import { DestroyRef, Injectable, Signal, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, firstValueFrom } from 'rxjs';

import { AccessService } from '../../../../core/api/access.service';
import { ProduceUploadUrlRequest, UploadUrlResponse } from '../../../../core/api/api-models';
import { BlobUploadService } from '../../../../core/api/blob-upload.service';
import { UploadService } from '../../../../core/api/upload.service';
import { VideosService } from '../../../../core/api/videos.service';
import { UploadTarget } from '../../../upload/upload-targets';
import { ExportJob, ExportService } from '../../export/export.service';
import { EditorProject } from '../../model/project';
import { SaveProblem, creatingProblem, isLostFile, uploadProblem } from './save-problem';

export type SaveStep = 'form' | 'creating' | 'uploading' | 'done' | 'failed';

export interface SaveRequest {
  readonly project: EditorProject;
  /** Null to only create the file. */
  readonly target: UploadTarget | null;
}

/** What the server says about a recording made earlier for this upload. */
type Refreshed = { readonly sas: string } | 'gone' | 'uploaded';

/** How long signing in again waits for the empty recording to be deleted. */
const DELETE_BEFORE_LEAVING_MS = 2000;

/** A recording that exists on the server, but whose file is not there yet. */
interface PendingRecording {
  readonly videoId: string;
  readonly name: string;
  readonly targetKey: string;
}

/**
 * Creates the video and uploads it. The finished file is kept, so that a failed upload can be tried
 * again without creating the video once more. Provide it in a component: it cleans up with it.
 */
@Injectable()
export class SaveFlow {
  private readonly exporter = inject(ExportService);
  private readonly uploads = inject(UploadService);
  private readonly blobs = inject(BlobUploadService);
  private readonly videos = inject(VideosService);
  private readonly access = inject(AccessService);

  private readonly currentStep = signal<SaveStep>('form');
  private readonly currentProblem = signal<SaveProblem | null>(null);
  private readonly currentRequest = signal<SaveRequest | null>(null);
  private readonly file = signal<{ project: EditorProject; blob: Blob } | null>(null);
  private readonly job = signal<ExportJob | null>(null);
  private readonly uploadPercent = signal(0);

  private controller: AbortController | null = null;
  private pending: PendingRecording | null = null;

  readonly step = this.currentStep.asReadonly();
  readonly problem = this.currentProblem.asReadonly();
  /** What is being saved, or was saved last. */
  readonly request = this.currentRequest.asReadonly();
  readonly busy = computed(() => this.step() === 'creating' || this.step() === 'uploading');
  readonly percent = computed(() =>
    this.step() === 'creating'
      ? Math.floor((this.job()?.progress() ?? 0) * 100)
      : this.uploadPercent(),
  );
  readonly secondsLeft: Signal<number | null> = computed(() => this.job()?.secondsLeft() ?? null);
  /** The finished video, unless the edit has changed since. */
  readonly finishedFile: Signal<Blob | null> = computed(() => {
    const request = this.request();
    return request && this.fileFor(request.project);
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.cancel();
      void this.discardPending();
    });
  }

  async start(request: SaveRequest): Promise<void> {
    if (this.busy()) return;
    const controller = new AbortController();
    this.controller = controller;
    this.currentRequest.set(request);
    this.currentProblem.set(null);
    const { signal } = controller;

    const { project, target } = request;
    let describe = (error: unknown): SaveProblem => creatingProblem(error, project);
    try {
      const blob = this.fileFor(project) ?? (await this.createFile(project, signal));
      if (target) {
        describe = (error) => uploadProblem(error, target);
        await this.upload(blob, project, target, signal);
      }
      this.currentStep.set('done');
    } catch (error) {
      // After a cancel the form is already back, or even the next save is running.
      if (signal.aborted) return;
      if (isLostFile(error)) this.file.set(null);
      this.currentProblem.set(describe(error));
      this.currentStep.set('failed');
    }
  }

  async retry(): Promise<void> {
    const request = this.request();
    if (request) await this.start(request);
  }

  /** Stops, and removes the recording if it was already created. A finished file is kept. */
  cancel(): void {
    if (!this.busy()) return;
    this.controller?.abort();
    this.job()?.cancel();
    void this.discardPending();
    this.currentStep.set('form');
  }

  /** Back to the form after the end, good or bad. */
  reset(): void {
    if (!this.busy()) this.currentStep.set('form');
  }

  private async createFile(project: EditorProject, signal: AbortSignal): Promise<Blob> {
    // Frees the memory of the old one first.
    this.file.set(null);
    const job = this.exporter.start(project);
    this.job.set(job);
    this.currentStep.set('creating');
    const blob = await job.result;
    signal.throwIfAborted();
    this.file.set({ project, blob });
    return blob;
  }

  private async upload(
    blob: Blob,
    project: EditorProject,
    target: UploadTarget,
    signal: AbortSignal,
  ): Promise<void> {
    this.uploadPercent.set(0);
    this.currentStep.set('uploading');
    const name = project.name.trim();
    const file = new File([blob], videoFileName(name), { type: 'video/webm' });
    const sas = await this.uploadUrl(file.name, name, project, target, signal);
    if (sas !== null) {
      await finished(this.blobs.upload(sas, file), signal, (percent) =>
        this.uploadPercent.set(percent),
      );
    }
    this.pending = null;
  }

  private async uploadUrl(
    fileName: string,
    name: string,
    project: EditorProject,
    target: UploadTarget,
    signal: AbortSignal,
  ): Promise<string | null> {
    const pending = this.pending;
    if (pending?.name === name && pending.targetKey === target.key) {
      const refreshed = await this.refresh(pending.videoId);
      signal.throwIfAborted();
      // The upload before had finished; only its answer was lost.
      if (refreshed === 'uploaded') return null;
      if (refreshed !== 'gone') return refreshed.sas;
      // It is not ours to delete any more.
      this.pending = null;
    }
    this.discardPending();

    const recordedAt = firstRecordedDate(project);
    const request: ProduceUploadUrlRequest = {
      nameOfVideo: name,
      fileName,
      recordedTimeUtc: recordedAt ?? undefined,
      sharingWithType: target.type,
      // The API wants it left out for the private library.
      sharedWith: target.sharedWith as string,
    };
    const { videoId, sas } = complete(await firstValueFrom(this.uploads.produceUploadUrl(request)));
    if (signal.aborted) {
      // Not through `pending`, which may already belong to the next save.
      void this.deleteRecording(videoId);
      throw signal.reason;
    }
    this.pending = { videoId, name, targetKey: target.key };
    return sas;
  }

  /**
   * The old address may have expired. Rejects when the user is signed out: the recording is then
   * kept, as deleting it would fail too.
   */
  private async refresh(videoId: string): Promise<Refreshed> {
    try {
      return { sas: complete(await firstValueFrom(this.uploads.refreshUploadUrl(videoId))).sas };
    } catch (error) {
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      // 403: somebody else's, which ours cannot be; 404: unknown or no access.
      if (status === 403 || status === 404) return 'gone';
      if (status === 409) return 'uploaded';
      if (status === 401 && (await this.isSignedIn())) return 'gone';
      throw error;
    }
  }

  /** Older servers answer 401 also for a recording they do not know. Another request tells. */
  private async isSignedIn(): Promise<boolean> {
    try {
      await firstValueFrom(this.access.getMyAccess());
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Deletes the recording that waits for its file, if there is one. Resolves when that is done,
   * or failed. For when the page is about to go away.
   */
  discardPending(): Promise<void> {
    const pending = this.pending;
    this.pending = null;
    return pending ? this.deleteRecording(pending.videoId) : Promise.resolve();
  }

  /** Before signing in again, which leaves the page. Waits a little for the deletion. */
  async discardBeforeLeaving(): Promise<void> {
    const wait = new Promise<void>((resolve) => setTimeout(resolve, DELETE_BEFORE_LEAVING_MS));
    await Promise.race([this.discardPending(), wait]);
  }

  /** Without its file a recording would stay in the user's list as "Processing" for ever. */
  private deleteRecording(videoId: string): Promise<void> {
    // Nothing more can be done when this fails.
    return new Promise((resolve) =>
      this.videos.deleteVideo(videoId).subscribe({ complete: resolve, error: () => resolve() }),
    );
  }

  private fileFor(project: EditorProject): Blob | null {
    const file = this.file();
    // Edits never change parts in place, so comparing references is enough. The name is not in the file.
    const isSame =
      file?.project.clips === project.clips &&
      file.project.sources === project.sources &&
      file.project.output === project.output;
    return file && isSame ? file.blob : null;
  }
}

/** Without the characters that Windows does not allow. */
export function videoFileName(name: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '');
  return `${safe || 'video'}.webm`;
}

function firstRecordedDate({ clips, sources }: EditorProject): Date | null {
  const recordedAt = sources.find((source) => source.id === clips.at(0)?.sourceId)?.recordedAt;
  const date = new Date(recordedAt ?? NaN);
  return Number.isNaN(date.getTime()) ? null : date;
}

function complete({ videoId, sas }: UploadUrlResponse): { videoId: string; sas: string } {
  if (!videoId || !sas) throw new Error('The API gave no upload address');
  return { videoId, sas };
}

/** Waits for the end of an observable; aborting unsubscribes. */
function finished<T>(
  source: Observable<T>,
  signal: AbortSignal,
  next: (value: T) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const subscription = source.subscribe({ next, error: reject, complete: resolve });
    const stop = () => {
      subscription.unsubscribe();
      reject(signal.reason);
    };
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
  });
}
