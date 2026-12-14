import { VideoPreviewPlayer } from './player';
import { PreviewPlayer, SourceStreams, ThumbnailProvider } from './preview-types';
import { VideoThumbnails } from './thumbnails';

export interface Preview {
  readonly player: PreviewPlayer;
  readonly thumbnails: ThumbnailProvider;
}

/** Both must be destroyed by the caller. */
export function createPreview(streams: SourceStreams): Preview {
  const thumbnails = new VideoThumbnails(streams, createVideo);
  const player = new VideoPreviewPlayer(streams, createVideo, {
    busy: (busy) => thumbnails.setPaused(busy),
    retried: (sourceId) => thumbnails.retry(sourceId),
  });
  return { player, thumbnails };
}

/**
 * Safari gives no pictures from a silent video that is not shown in the page, so it is there, but
 * cannot be seen. The slot that uses it takes it out again.
 */
function createVideo(): HTMLVideoElement {
  const video = document.createElement('video');
  video.setAttribute('aria-hidden', 'true');
  video.tabIndex = -1;
  Object.assign(video.style, {
    position: 'fixed',
    top: '0',
    width: '1px',
    height: '1px',
    opacity: '0',
    pointerEvents: 'none',
  });
  document.body.append(video);
  return video;
}
