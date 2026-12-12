/** Contracts between container code, decoding and export. Times are integer microseconds. */

/** Random access to a file. Reads past the end are shortened, never an error. */
export interface ByteSource {
  /** Total size in bytes. */
  readonly size: number;
  read(offset: number, length: number, signal?: AbortSignal): Promise<Uint8Array>;
}

export interface EncodedPacket {
  readonly data: Uint8Array;
  readonly timestamp: number;
  /** Null when the container does not say. */
  readonly duration: number | null;
  readonly isKey: boolean;
}

export interface VideoTrackInfo {
  readonly kind: 'video';
  /** Display size after the container's rotation is ignored and pixel aspect is applied. */
  readonly width: number;
  readonly height: number;
  /** Ready for VideoDecoder.configure(). */
  readonly decoderConfig: VideoDecoderConfig;
}

export interface AudioTrackInfo {
  readonly kind: 'audio';
  readonly sampleRate: number;
  readonly channels: number;
  /** Ready for AudioDecoder.configure(). */
  readonly decoderConfig: AudioDecoderConfig;
}

export interface MediaDemuxer {
  readonly container: 'webm' | 'mp4';
  readonly duration: number;
  readonly video: VideoTrackInfo;
  readonly audio: AudioTrackInfo | null;
  /**
   * Packets in decode order, starting at the last key packet at or before `from` and ending once every packet
   * needed to show `to` has been returned. Timestamps start at 0 for the start of the file. Reads lazily;
   * stopping the iteration stops reading.
   */
  packets(
    kind: 'video' | 'audio',
    from: number,
    to: number,
    signal?: AbortSignal,
  ): AsyncIterable<EncodedPacket>;
}

export type MediaErrorCode = 'unsupported' | 'corrupt' | 'network' | 'unauthorized' | 'not-found';

export class MediaError extends Error {
  constructor(
    readonly code: MediaErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'MediaError';
  }
}
