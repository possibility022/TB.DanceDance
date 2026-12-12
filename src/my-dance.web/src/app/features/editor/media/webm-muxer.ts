import { colourElement } from './color-space';
import {
  EbmlId,
  concat,
  element,
  encodeSize,
  encodeUint,
  floatElement,
  stringElement,
  uintElement,
} from './ebml';
import { EncodedPacket } from './media-types';

export interface WebmMuxerOptions {
  readonly video: {
    readonly codec: 'vp9' | 'vp8';
    readonly width: number;
    readonly height: number;
    readonly frameRate: number;
  };
  readonly audio?: {
    readonly sampleRate: number;
    readonly channels: number;
    /** The OpusHead that AudioEncoder returns as `decoderConfig.description`. */
    readonly codecPrivate: Uint8Array;
    /** Microseconds of silence the encoder puts in front of the sound. */
    readonly codecDelay: number;
  };
  readonly creationTime?: Date;
}

const VIDEO_TRACK = 1;
const AUDIO_TRACK = 2;
/** Milliseconds. Timestamps within a cluster are signed 16-bit numbers, so 32 s is the hard limit. */
const MAX_CLUSTER_DURATION = 5000;
const FOLD_SIZE = 8 * 1024 * 1024;
const APP_NAME = 'DanceDance';

export interface AudioPacket extends EncodedPacket {
  /** Microseconds at the end of the packet that players drop: the sound ended earlier. */
  readonly discardPadding?: number;
}

interface Cue {
  readonly time: number;
  /** Relative to the first cluster. */
  readonly clusterOffset: number;
}

interface Cluster {
  readonly time: number;
  readonly parts: Uint8Array[];
  size: number;
}

/**
 * Writes a WebM file while the encoders run. Packets of a track must arrive in order; data is kept
 * by reference until it is written. One track waits in memory until the other has caught up, so feed
 * both at about the same pace.
 */
export class WebmMuxer {
  private readonly videoQueue: EncodedPacket[] = [];
  private readonly audioQueue: AudioPacket[] = [];
  private videoEnded = false;
  private audioEnded: boolean;

  private cluster: Cluster | null = null;
  private readonly cues: Cue[] = [];
  /** Finished clusters. The browser can keep blobs on disk. */
  private readonly blobs: Blob[] = [];
  private unfolded: Uint8Array[] = [];
  private unfoldedSize = 0;
  private writtenSize = 0;
  /** Microseconds. */
  private duration = 0;
  private colorSpace: VideoColorSpaceInit = {};

  constructor(private readonly options: WebmMuxerOptions) {
    this.audioEnded = !options.audio;
  }

  addVideo(packet: EncodedPacket): void {
    if (this.videoEnded) throw new Error('The video track has ended');
    this.videoQueue.push(packet);
    this.writeReady();
  }

  /**
   * Timestamps are the ones AudioEncoder gives: the first packet is at 0 although it starts with the
   * codec delay. The demuxer, like a player, returns them with the delay subtracted.
   */
  addAudio(packet: AudioPacket): void {
    if (this.audioEnded) throw new Error('There is no audio track or it has ended');
    this.audioQueue.push(packet);
    this.writeReady();
  }

  /**
   * The `decoderConfig.colorSpace` of VideoEncoder. It comes with the first packet, so it can be set
   * at any time before `finalize`. Without it players have to guess the colours.
   */
  setVideoColorSpace(colorSpace: VideoColorSpaceInit): void {
    this.colorSpace = colorSpace;
  }

  /** Lets the sound continue without waiting for more video. */
  endVideo(): void {
    this.videoEnded = true;
    this.writeReady();
  }

  /** Lets the video continue without waiting for more sound. */
  endAudio(): void {
    this.audioEnded = true;
    this.writeReady();
  }

  finalize(): Blob {
    this.endVideo();
    this.endAudio();
    this.closeCluster();
    this.fold();

    const head = this.head();
    const cues = this.cueElement(head.length);
    const segmentSize = head.length + this.writtenSize + cues.length;
    const header = concat([
      ebmlHeader(),
      encodeUint(EbmlId.Segment),
      encodeSize(segmentSize, 8),
      head,
    ]);
    return new Blob([header as BlobPart, ...this.blobs, cues as BlobPart], { type: 'video/webm' });
  }

  private writeReady(): void {
    while (true) {
      const video = this.videoQueue.at(0);
      const audio = this.audioQueue.at(0);
      if ((!video && !this.videoEnded) || (!audio && !this.audioEnded)) return;
      // Video goes first when equal, so that a key frame's cluster also has the sound that follows it.
      if (video && (!audio || video.timestamp <= audio.timestamp)) {
        this.videoQueue.shift();
        this.write(VIDEO_TRACK, video);
      } else if (audio) {
        this.audioQueue.shift();
        this.write(AUDIO_TRACK, audio);
      } else {
        return;
      }
    }
  }

  private write(track: number, packet: AudioPacket): void {
    const { video, audio } = this.options;
    const isVideo = track === VIDEO_TRACK;
    const isVideoKey = isVideo && packet.isKey;
    const time = Math.max(0, Math.round(packet.timestamp / 1000));
    if (!this.cluster || isVideoKey || time - this.cluster.time >= MAX_CLUSTER_DURATION) {
      this.closeCluster();
      this.cluster = { time, parts: [uintElement(EbmlId.ClusterTimestamp, time)], size: 0 };
      this.cluster.size = this.cluster.parts[0].length;
    }
    if (isVideoKey) this.cues.push({ time, clusterOffset: this.writtenSize });

    const relativeTime = time - this.cluster.time;
    if (relativeTime < -0x8000) throw new Error('Packets are out of order');
    const blockStart = Uint8Array.of(0x80 | track, (relativeTime >> 8) & 0xff, relativeTime & 0xff);
    const padding = packet.discardPadding ?? 0;
    const parts =
      padding > 0
        ? blockGroup(blockStart, packet, padding)
        : [
            encodeUint(EbmlId.SimpleBlock),
            encodeSize(packet.data.length + 4),
            blockStart,
            Uint8Array.of(packet.isKey ? 0x80 : 0),
            packet.data,
          ];
    this.cluster.parts.push(...parts);
    this.cluster.size += parts.reduce((size, part) => size + part.length, 0);

    const usualDuration = isVideo ? 1_000_000 / video.frameRate : 0;
    const delay = isVideo ? 0 : (audio?.codecDelay ?? 0);
    const end = packet.timestamp + (packet.duration ?? usualDuration) - delay;
    this.duration = Math.max(this.duration, end);
  }

  private closeCluster(): void {
    if (!this.cluster) return;
    const { parts, size } = this.cluster;
    const header = concat([encodeUint(EbmlId.Cluster), encodeSize(size)]);
    this.unfolded.push(header, ...parts);
    this.unfoldedSize += header.length + size;
    this.writtenSize += header.length + size;
    this.cluster = null;
    if (this.unfoldedSize >= FOLD_SIZE) this.fold();
  }

  private fold(): void {
    this.blobs.push(new Blob(this.unfolded as BlobPart[]));
    this.unfolded = [];
    this.unfoldedSize = 0;
  }

  /** Everything in the segment before the first cluster. */
  private head(): Uint8Array {
    const info = this.infoElement();
    const tracks = this.trackElement();
    const tags = this.tagElement();
    const seekHead = (positions: readonly [id: number, position: number][]) =>
      element(
        EbmlId.SeekHead,
        ...positions.map(([id, position]) =>
          element(
            EbmlId.Seek,
            element(EbmlId.SeekId, encodeUint(id)),
            // Fixed length, so the size is known before the positions are.
            uintElement(EbmlId.SeekPosition, position, 8),
          ),
        ),
      );
    const targets: number[] = [EbmlId.Info, EbmlId.Tracks, EbmlId.Cues];
    if (tags.length > 0) targets.push(EbmlId.Tags);
    const infoAt = seekHead(targets.map((id) => [id, 0])).length;
    const tracksAt = infoAt + info.length;
    const tagsAt = tracksAt + tracks.length;
    const cuesAt = tagsAt + tags.length + this.writtenSize;
    const positions = [infoAt, tracksAt, cuesAt, tagsAt];
    return concat([seekHead(targets.map((id, i) => [id, positions[i]])), info, tracks, tags]);
  }

  private infoElement(): Uint8Array {
    const { creationTime } = this.options;
    return element(
      EbmlId.Info,
      uintElement(EbmlId.TimestampScale, 1_000_000),
      stringElement(EbmlId.MuxingApp, APP_NAME),
      stringElement(EbmlId.WritingApp, APP_NAME),
      floatElement(EbmlId.Duration, this.duration / 1000),
      ...(creationTime ? [dateElement(creationTime)] : []),
    );
  }

  private trackElement(): Uint8Array {
    const { video, audio } = this.options;
    const common = (number: number, type: number) => [
      uintElement(EbmlId.TrackNumber, number),
      uintElement(EbmlId.TrackUid, number),
      uintElement(EbmlId.TrackType, type),
      uintElement(EbmlId.FlagLacing, 0),
      stringElement(EbmlId.Language, 'und'),
    ];
    const tracks = [
      element(
        EbmlId.TrackEntry,
        ...common(VIDEO_TRACK, 1),
        stringElement(EbmlId.CodecId, video.codec === 'vp9' ? 'V_VP9' : 'V_VP8'),
        uintElement(EbmlId.DefaultDuration, Math.round(1e9 / video.frameRate)),
        element(
          EbmlId.Video,
          uintElement(EbmlId.PixelWidth, video.width),
          uintElement(EbmlId.PixelHeight, video.height),
          colourElement(this.colorSpace),
        ),
      ),
    ];
    if (audio) {
      tracks.push(
        element(
          EbmlId.TrackEntry,
          ...common(AUDIO_TRACK, 2),
          stringElement(EbmlId.CodecId, 'A_OPUS'),
          element(EbmlId.CodecPrivate, audio.codecPrivate),
          uintElement(EbmlId.CodecDelay, Math.round(audio.codecDelay * 1000)),
          uintElement(EbmlId.SeekPreRoll, 80_000_000),
          element(
            EbmlId.Audio,
            floatElement(EbmlId.SamplingFrequency, audio.sampleRate),
            uintElement(EbmlId.Channels, audio.channels),
          ),
        ),
      );
    }
    return element(EbmlId.Tracks, ...tracks);
  }

  /**
   * The converter takes the recorded date from a tag with exactly this name on a stream; the date in
   * the segment info only shows up as a tag of the whole file.
   */
  private tagElement(): Uint8Array {
    const { creationTime } = this.options;
    if (!creationTime) return new Uint8Array(0);
    return element(
      EbmlId.Tags,
      element(
        EbmlId.Tag,
        element(EbmlId.Targets, uintElement(EbmlId.TagTrackUid, VIDEO_TRACK)),
        element(
          EbmlId.SimpleTag,
          stringElement(EbmlId.TagName, 'creation_time'),
          stringElement(EbmlId.TagString, creationTime.toISOString().replace('Z', '000Z')),
        ),
      ),
    );
  }

  private cueElement(headSize: number): Uint8Array {
    return element(
      EbmlId.Cues,
      ...this.cues.map(({ time, clusterOffset }) =>
        element(
          EbmlId.CuePoint,
          uintElement(EbmlId.CueTime, time),
          element(
            EbmlId.CueTrackPositions,
            uintElement(EbmlId.CueTrack, VIDEO_TRACK),
            uintElement(EbmlId.CueClusterPosition, headSize + clusterOffset),
          ),
        ),
      ),
    );
  }
}

function ebmlHeader(): Uint8Array {
  return element(
    EbmlId.Header,
    uintElement(EbmlId.Version, 1),
    uintElement(EbmlId.ReadVersion, 1),
    uintElement(EbmlId.MaxIdLength, 4),
    uintElement(EbmlId.MaxSizeLength, 8),
    stringElement(EbmlId.DocType, 'webm'),
    uintElement(EbmlId.DocTypeVersion, 4),
    uintElement(EbmlId.DocTypeReadVersion, 2),
  );
}

/** Matroska dates are nanoseconds since 2001. */
function dateElement(date: Date): Uint8Array {
  const data = new Uint8Array(8);
  const milliseconds = date.getTime() - Date.UTC(2001, 0, 1);
  new DataView(data.buffer).setBigInt64(0, BigInt(milliseconds) * 1_000_000n);
  return element(EbmlId.DateUtc, data);
}

/** A block with a duration and padding to drop; a SimpleBlock cannot have them. */
function blockGroup(blockStart: Uint8Array, packet: AudioPacket, padding: number): Uint8Array[] {
  const block = element(EbmlId.Block, blockStart, Uint8Array.of(0), packet.data);
  const duration = Math.round((packet.duration ?? 0) / 1000);
  return [
    element(
      EbmlId.BlockGroup,
      block,
      uintElement(EbmlId.BlockDuration, duration),
      // A signed integer in nanoseconds; 4 bytes keep the sign bit clear for anything under 2 s.
      uintElement(EbmlId.DiscardPadding, Math.round(padding * 1000), 4),
    ),
  ];
}
