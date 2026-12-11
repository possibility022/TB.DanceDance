import { VideoPreviewPlayer } from './player';
import { PreviewPlayer, ThumbnailProvider } from './preview-types';
import { VideoThumbnails } from './thumbnails';
import { StreamUrl } from './video-slot';

export interface PreviewOptions {
  /** A new URL of the recording with a valid access token. Rejects when the session has expired. */
  readonly streamUrl: StreamUrl;
}

export interface Preview {
  readonly player: PreviewPlayer;
  readonly thumbnails: ThumbnailProvider;
}

/** Both must be destroyed by the caller. */
export function createPreview({ streamUrl }: PreviewOptions): Preview {
  const createVideo = () => document.createElement('video');
  const thumbnails = new VideoThumbnails(streamUrl, createVideo);
  const player = new VideoPreviewPlayer(streamUrl, createVideo, {
    busy: (busy) => thumbnails.setPaused(busy),
    retried: (sourceId) => thumbnails.retry(sourceId),
  });
  return { player, thumbnails };
}
