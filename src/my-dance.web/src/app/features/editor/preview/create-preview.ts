import { VideoPreviewPlayer } from './player';
import { PreviewPlayer, SourceStreams, ThumbnailProvider } from './preview-types';
import { VideoThumbnails } from './thumbnails';

export interface Preview {
  readonly player: PreviewPlayer;
  readonly thumbnails: ThumbnailProvider;
}

/** Both must be destroyed by the caller. */
export function createPreview(streams: SourceStreams): Preview {
  const createVideo = () => document.createElement('video');
  const thumbnails = new VideoThumbnails(streams, createVideo);
  const player = new VideoPreviewPlayer(streams, createVideo, {
    busy: (busy) => thumbnails.setPaused(busy),
    retried: (sourceId) => thumbnails.retry(sourceId),
  });
  return { player, thumbnails };
}
