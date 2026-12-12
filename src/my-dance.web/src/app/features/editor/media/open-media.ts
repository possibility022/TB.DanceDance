import { EbmlId, readUint } from './ebml';
import { ByteSource, MediaDemuxer, MediaError } from './media-types';
import { Mp4Demuxer } from './mp4-demuxer';
import { looksLikeMp4 } from './mp4-detect';
import { WebmDemuxer } from './webm-demuxer';

/** Picks the reader by content: the server's content type is not always right. */
export async function openMedia(source: ByteSource, signal?: AbortSignal): Promise<MediaDemuxer> {
  const firstBytes = await source.read(0, 8, signal);
  if (readUint(firstBytes.subarray(0, 4)) === EbmlId.Header) {
    return WebmDemuxer.open(source, signal);
  }
  if (looksLikeMp4(firstBytes)) return Mp4Demuxer.open(source, signal);
  throw new MediaError('unsupported', 'The file is neither WebM nor MP4');
}
