import { inject, Injectable, Signal, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { VideosService } from '../../../core/api/videos.service';
import { AuthService } from '../../../core/auth/auth.service';
import { EditorProject } from '../model/project';
import { ExportError, FromWorker, ToWorker } from './messages';
import { TimeLeft } from './time-left';

export type ExportState = 'running' | 'done' | 'failed' | 'cancelled';

export interface ExportJob {
  readonly state: Signal<ExportState>;
  /** 0..1 */
  readonly progress: Signal<number>;
  /** Null while it is too early to tell. */
  readonly secondsLeft: Signal<number | null>;
  /** The WebM file. Rejects with an ExportError, also when cancelled. */
  readonly result: Promise<Blob>;
  cancel(): void;
}

/** Renders projects in a worker, so that the page stays usable. */
@Injectable({ providedIn: 'root' })
export class ExportService {
  private readonly auth = inject(AuthService);
  private readonly videos = inject(VideosService);

  start(project: EditorProject): ExportJob {
    const worker = this.createWorker();
    const send = (message: ToWorker) => worker.postMessage(message);
    const state = signal<ExportState>('running');
    const progress = signal(0);
    const secondsLeft = signal<number | null>(null);
    const timeLeft = new TimeLeft(performance.now());

    let settle!: { resolve: (file: Blob) => void; reject: (error: ExportError) => void };
    const result = new Promise<Blob>((resolve, reject) => (settle = { resolve, reject }));
    // Callers may only look at `state`; that must not count as an unhandled error.
    result.catch(() => undefined);

    const finish = (outcome: Blob | ExportError) => {
      if (state() !== 'running') return;
      // Also frees the decoders and whatever they hold.
      worker.terminate();
      secondsLeft.set(null);
      if (outcome instanceof Blob) {
        progress.set(1);
        state.set('done');
        settle.resolve(outcome);
      } else {
        state.set(outcome.code === 'cancelled' ? 'cancelled' : 'failed');
        settle.reject(outcome);
      }
    };

    worker.onmessage = async ({ data }: MessageEvent<FromWorker>) => {
      if (state() !== 'running') return;
      switch (data.type) {
        case 'url-request': {
          const url = await this.streamUrl(data.sourceId);
          if (state() === 'running') send({ type: 'url', requestId: data.requestId, url });
          break;
        }
        case 'progress':
          progress.set(data.value);
          secondsLeft.set(timeLeft.update(data.value, performance.now()));
          break;
        case 'done':
          finish(data.file);
          break;
        case 'failed':
          finish(new ExportError(data.code, data.message));
          break;
      }
    };
    worker.onerror = () => finish(new ExportError('unknown', 'The export stopped unexpectedly'));
    send({ type: 'start', project });

    const cancel = () => finish(new ExportError('cancelled', 'The export was cancelled'));
    return { state, progress, secondsLeft, result, cancel };
  }

  /** Replaced in tests. */
  protected createWorker(): Worker {
    return new Worker(new URL('./export.worker', import.meta.url), { type: 'module' });
  }

  /** Null when the user is no longer signed in. */
  private async streamUrl(sourceId: string): Promise<string | null> {
    try {
      const token = await firstValueFrom(this.auth.getAccessToken());
      return token ? this.videos.streamUrl(sourceId, token) : null;
    } catch {
      return null;
    }
  }
}
