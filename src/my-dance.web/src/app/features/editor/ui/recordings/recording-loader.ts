import { Injectable, inject } from '@angular/core';

import { VideoInformation } from '../../../../core/api/api-models';
import { HttpByteSource } from '../../media/byte-source';
import { MediaDemuxer, MediaError, MediaErrorCode } from '../../media/media-types';
import { openMedia } from '../../media/open-media';
import { MIN_CLIP_SECONDS, ProjectSource } from '../../model/project';
import { RecordingAccess } from '../../recording-access';

export type RecordingProblem = MediaErrorCode | 'not-owner' | 'not-ready';

export class RecordingError extends Error {
  constructor(
    readonly problem: RecordingProblem,
    options?: ErrorOptions,
  ) {
    super(`Recording: ${problem}`, options);
    this.name = 'RecordingError';
  }
}

export interface LoadedRecording {
  readonly source: ProjectSource;
  /** Frames per second, or null when it could not be measured. */
  readonly fps: number | null;
}

/** Finds out what the editor needs to know about a recording. Rejects with RecordingError. */
@Injectable({ providedIn: 'root' })
export class RecordingLoader {
  private readonly access = inject(RecordingAccess);

  async loadById(blobId: string, signal?: AbortSignal): Promise<LoadedRecording> {
    const video = await this.access.getVideo(blobId).catch((cause: unknown) => {
      throw new RecordingError(problemOf(cause), { cause });
    });
    return this.load({ ...video, blobId }, signal);
  }

  async load(video: VideoInformation, signal?: AbortSignal): Promise<LoadedRecording> {
    if (!video.isOwner) throw new RecordingError('not-owner');
    const blobId = video.blobId;
    if (!video.converted || !blobId) throw new RecordingError('not-ready');
    try {
      const file = await HttpByteSource.open({
        target: (renew) => this.access.streamRequest(blobId, renew),
        signal,
      });
      const media = await openMedia(file, signal);
      const duration = media.duration / 1e6;
      if (!(duration >= MIN_CLIP_SECONDS)) throw new RecordingError('corrupt');
      return {
        source: {
          id: blobId,
          name: nameWithoutExtension(video.name ?? ''),
          recordedAt: toIsoDate(video.recordedDateTime),
          duration,
          width: media.video.width,
          height: media.video.height,
          hasAudio: media.audio !== null,
        },
        fps: await measureFps(media, signal).catch(() => null),
      };
    } catch (error) {
      if (error instanceof RecordingError || signal?.aborted) throw error;
      let problem = problemOf(error);
      if (problem === 'unauthorized') problem = await this.access.whyRefused(blobId);
      throw new RecordingError(problem, { cause: error });
    }
  }
}

export function describeProblem(problem: RecordingProblem): string {
  switch (problem) {
    case 'not-owner':
      return 'Only the owner of a recording can edit it.';
    case 'not-ready':
      return 'This recording is still being processed. Try again in a few minutes.';
    case 'not-found':
      return 'This recording is no longer available.';
    case 'unauthorized':
      return 'Your session has expired. Sign in again to continue.';
    case 'network':
      return 'We couldn’t reach the recording. Check your connection and try again.';
    case 'unsupported':
    case 'corrupt':
      return 'The editor can’t read this recording.';
  }
}

/** People's recordings are often still named after the file they came from. */
export function nameWithoutExtension(name: string): string {
  return name.trim().replace(/(.)\.(mp4|m4v|mov|webm|mkv|avi|wmv|3gp|mts|m2ts|mpe?g)$/i, '$1');
}

/** The first second is enough, and it is usually in memory already. */
async function measureFps(media: MediaDemuxer, signal?: AbortSignal): Promise<number | null> {
  let frames = 0;
  let first = Infinity;
  let last = -Infinity;
  for await (const packet of media.packets('video', 0, 1_000_000, signal)) {
    frames++;
    first = Math.min(first, packet.timestamp);
    last = Math.max(last, packet.timestamp);
  }
  return frames > 1 ? ((frames - 1) * 1e6) / (last - first) : null;
}

/** The API model says Date, but JSON brings a string. */
function toIsoDate(value: Date | string | undefined): string | null {
  const time = value ? new Date(value) : null;
  return time && !Number.isNaN(time.getTime()) ? time.toISOString() : null;
}

function problemOf(error: unknown): RecordingProblem {
  return error instanceof MediaError ? error.code : 'network';
}
