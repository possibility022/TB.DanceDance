import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { VideoInformation } from '../../core/api/api-models';
import { VideosService } from '../../core/api/videos.service';
import { AuthService } from '../../core/auth/auth.service';
import { MediaError } from './media/media-types';
import { RefusalReason, SourceStreams } from './preview/preview-types';

/** Gives preview, export and picker the addresses of recordings, and explains why one does not work. */
@Injectable({ providedIn: 'root' })
export class RecordingAccess implements SourceStreams {
  private readonly videos = inject(VideosService);
  private readonly auth = inject(AuthService);

  /** Asks for a token each time, because it expires while somebody edits. Rejects without one. */
  async streamUrl(blobId: string): Promise<string> {
    const token = await firstValueFrom(this.auth.getAccessToken());
    if (!token) throw new MediaError('unauthorized', 'There is no access token');
    return this.videos.streamUrl(blobId, token);
  }

  /**
   * The stream answers 401 both for an expired session and for a recording that is gone. Asking for
   * the recording itself tells which one it is.
   */
  async whyRefused(blobId: string): Promise<RefusalReason> {
    try {
      await firstValueFrom(this.videos.getVideo(blobId));
      // Nothing speaks against it, so trying again later can help.
      return 'network';
    } catch (error) {
      return reasonOf(error);
    }
  }

  /** Rejects with a MediaError. */
  async getVideo(blobId: string): Promise<VideoInformation> {
    try {
      const { videoInformation } = await firstValueFrom(this.videos.getVideo(blobId));
      if (videoInformation) return videoInformation;
    } catch (cause) {
      throw new MediaError(reasonOf(cause), 'The server gave no recording', { cause });
    }
    throw new MediaError('not-found', 'The server gave no recording');
  }
}

function reasonOf(error: unknown): RefusalReason {
  const status = error instanceof HttpErrorResponse ? error.status : 0;
  if (status === 401) return 'unauthorized';
  return status === 403 || status === 404 ? 'not-found' : 'network';
}
