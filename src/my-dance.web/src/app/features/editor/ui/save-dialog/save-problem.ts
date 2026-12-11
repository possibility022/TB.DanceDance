import { HttpErrorResponse } from '@angular/common/http';

import { ExportError, ExportErrorCode } from '../../export/messages';
import { EditorProject } from '../../model/project';
import { UploadTarget } from '../../../upload/upload-targets';

/** What went wrong, in words for the user: what happened and what to do next. */
export interface SaveProblem {
  readonly message: string;
  readonly signedOut: boolean;
  /** The recording that is gone, so that its clips can be removed. */
  readonly missingSourceId?: string;
}

const EXPORT_MESSAGES: Record<ExportErrorCode, string> = {
  network:
    'The connection was lost while reading your recordings. Check your internet connection and try again.',
  unauthorized: 'You are signed out. Sign in again and save once more.',
  'not-found':
    'A recording in this edit is no longer available. Go back to the edit, remove its clips and save again.',
  corrupt:
    'A recording in this edit can’t be read. Go back to the edit, remove its clips and save again.',
  unsupported:
    'This browser can’t read a recording in this edit. Try a current Chrome or Edge, or remove its clips.',
  encoder:
    'This browser couldn’t create the video. Choose 720p, or use another browser, such as a current Chrome or Edge.',
  cancelled: 'Creating the video was stopped. Try again.',
  // Running out of memory ends the worker without a reason, so this is the likely cause.
  unknown:
    'The video couldn’t be created. It may be too big for this browser’s memory. Close other tabs, choose 720p or make the edit shorter.',
};

export function creatingProblem(error: unknown, project: EditorProject): SaveProblem {
  const code = error instanceof ExportError ? error.code : 'unknown';
  if (error instanceof ExportError && code === 'not-found') {
    const source = project.sources.find(({ id }) => id === error.sourceId);
    if (source) {
      const name = source.name || 'Untitled recording';
      return {
        message: `“${name}” is no longer available. Remove its clips from this edit, then save again.`,
        signedOut: false,
        missingSourceId: source.id,
      };
    }
  }
  return { message: EXPORT_MESSAGES[code], signedOut: code === 'unauthorized' };
}

export function uploadProblem(error: unknown, target: UploadTarget): SaveProblem {
  const status = error instanceof HttpErrorResponse ? error.status : null;
  if (status === 401 || status === 403) {
    if (target.key === 'private') {
      return {
        message: 'You are signed out. Download the video to keep it, then sign in again.',
        signedOut: true,
      };
    }
    // The API answers the same when the user may not upload to this place.
    return {
      message: `The video couldn’t be saved to “${target.label}”. You may have lost access to it, or you are signed out. Choose another place, or download the video and sign in again.`,
      signedOut: true,
    };
  }
  if (isLostFile(error)) {
    return {
      message:
        'The browser no longer has the finished video, probably because storage is full. Free some space and try again.',
      signedOut: false,
    };
  }
  if (status !== null && status >= 400) {
    return {
      message: 'Dance Dance couldn’t save the video. Try again in a moment, or download it.',
      signedOut: false,
    };
  }
  return {
    message:
      'The upload was interrupted. Check your internet connection and try again. The video is ready and doesn’t have to be created again.',
    signedOut: false,
  };
}

/** Browsers keep large files on disk and can fail to read them back. */
export function isLostFile(error: unknown): boolean {
  const name = error instanceof Error ? error.name : '';
  return name === 'NotReadableError' || name === 'NotFoundError';
}
