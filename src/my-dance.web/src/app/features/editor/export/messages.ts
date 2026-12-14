import { HttpRequestTarget } from '../media/byte-source';
import { MediaError, MediaErrorCode } from '../media/media-types';
import { EditorProject } from '../model/project';

export type ExportErrorCode = MediaErrorCode | 'encoder' | 'cancelled' | 'unknown';

export class ExportError extends Error {
  constructor(
    readonly code: ExportErrorCode,
    message: string,
    options?: ErrorOptions,
    /** The recording that caused it, when that is known. */
    readonly sourceId?: string,
  ) {
    super(message, options);
    this.name = 'ExportError';
  }
}

export function toExportError(error: unknown): ExportError {
  if (error instanceof ExportError) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof MediaError) return new ExportError(error.code, message, { cause: error });
  const isAbort = error instanceof Error && error.name === 'AbortError';
  return new ExportError(isAbort ? 'cancelled' : 'unknown', message, { cause: error });
}

/** `target` is null when the user is no longer signed in. */
export type ToWorker =
  | { readonly type: 'start'; readonly project: EditorProject }
  | {
      readonly type: 'target';
      readonly requestId: number;
      readonly target: HttpRequestTarget | null;
    };

export type FromWorker =
  | {
      readonly type: 'target-request';
      readonly requestId: number;
      readonly sourceId: string;
      readonly renew: boolean;
    }
  | { readonly type: 'progress'; readonly value: number }
  | { readonly type: 'done'; readonly file: Blob }
  | { readonly type: 'failed'; readonly code: ExportErrorCode; readonly message: string };
