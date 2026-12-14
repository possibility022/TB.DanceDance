import { completeColorSpace, readColour } from './color-space';
import {
  EbmlId,
  ElementHeader,
  MAX_HEADER_SIZE,
  UNKNOWN_SIZE,
  children,
  corrupt,
  readFloat,
  readHeader,
  readId,
  readString,
  readUint,
} from './ebml';
import {
  AudioTrackInfo,
  ByteSource,
  EncodedPacket,
  MediaDemuxer,
  MediaError,
  VideoTrackInfo,
} from './media-types';
import { Vp9KeyFrame, parseVp9KeyFrame, vp9CodecString } from './vp9';
import { Block, parseBlock, parseBlockGroup } from './webm-block';

const READ_AHEAD = 1024 * 1024;
/** Guards against allocating what a damaged size field asks for. */
const MAX_ELEMENT_SIZE = 64 * 1024 * 1024;
/** How far tracks may be apart in the file. Further away a track is taken to have a hole or to have ended. */
const MAX_INTERLEAVE = 10_000_000;

/** Microseconds; 4096 samples at 44.1 kHz. */
const MAX_VORBIS_PACKET = 93_000;

/** Elements that can follow a cluster. They end a cluster of unknown size. */
const TOP_LEVEL_IDS: ReadonlySet<number> = new Set([
  EbmlId.SeekHead,
  EbmlId.Info,
  EbmlId.Tracks,
  EbmlId.Cluster,
  EbmlId.Cues,
  EbmlId.Tags,
  EbmlId.Chapters,
  EbmlId.Attachments,
]);

interface Track {
  readonly number: number;
  readonly codecId: string;
  readonly codecPrivate: Uint8Array | null;
  /** Microseconds. */
  readonly defaultDuration: number | null;
  /** Microseconds. */
  readonly codecDelay: number;
  readonly settings: ReadonlyMap<number, Uint8Array>;
}

interface Segment {
  readonly start: number;
  readonly end: number;
  readonly firstCluster: number;
  /** Microseconds per timestamp unit. */
  readonly timestampScale: number;
  readonly duration: number | null;
  readonly video: Track;
  readonly audio: Track | null;
  readonly cues: readonly ClusterRef[] | null;
}

interface ClusterRef {
  readonly position: number;
  readonly time: number;
}

/** The frames of one block, and where that block is. */
interface PacketGroup {
  /** Position of the block element. */
  readonly position: number;
  readonly clusterTime: number;
  readonly packets: readonly EncodedPacket[];
}

export class WebmDemuxer implements MediaDemuxer {
  readonly container = 'webm';

  private constructor(
    readonly duration: number,
    readonly video: VideoTrackInfo,
    readonly audio: AudioTrackInfo | null,
    private readonly clusters: ClusterReader,
    private readonly index: ClusterIndex,
  ) {}

  static async open(source: ByteSource, signal?: AbortSignal): Promise<MediaDemuxer> {
    const segment = await readSegment(source, signal);
    const clusters = new ClusterReader(source, segment);
    const index = new ClusterIndex(clusters, segment);
    const audio = segment.audio && audioInfo(segment.audio);
    const video = await videoInfo(segment, clusters, signal);
    const duration = segment.duration ?? (await measureDuration(segment, clusters, index, signal));
    return new WebmDemuxer(duration, video, audio, clusters, index);
  }

  packets(
    kind: 'video' | 'audio',
    from: number,
    to: number,
    signal?: AbortSignal,
  ): AsyncGenerator<EncodedPacket> {
    if (kind === 'audio' && this.audio?.decoderConfig.codec === 'vorbis') {
      return relabelFirst(this.rawPackets(kind, from - MAX_VORBIS_PACKET, to, signal));
    }
    return this.rawPackets(kind, from, to, signal);
  }

  private async *rawPackets(
    kind: 'video' | 'audio',
    from: number,
    to: number,
    signal?: AbortSignal,
  ): AsyncGenerator<EncodedPacket> {
    signal?.throwIfAborted();
    const start = await this.findStart(kind, from, signal);
    let started = false;
    for await (const group of this.clusters.read(kind, start.cluster, signal)) {
      if (group.position < start.position) continue;
      if (group.clusterTime > to + MAX_INTERLEAVE) return;
      for (const packet of group.packets) {
        signal?.throwIfAborted();
        if (packet.timestamp > to) return;
        // Only matters for a file that does not begin with a key frame.
        started ||= packet.isKey;
        if (!started) continue;
        yield packet;
      }
    }
  }

  /** Finds the block with the last key packet at or before `from`. */
  private async findStart(
    kind: 'video' | 'audio',
    from: number,
    signal?: AbortSignal,
  ): Promise<{ cluster: number; position: number }> {
    let end = Infinity;
    let cluster = await this.index.find(from, signal);
    while (true) {
      let position: number | null = null;
      for await (const group of this.clusters.read(kind, cluster.position, signal, end)) {
        if (group.clusterTime > from + MAX_INTERLEAVE) break;
        if (group.packets[0].timestamp > from) break;
        if (group.packets[0].isKey) position = group.position;
      }
      if (position !== null) return { cluster: cluster.position, position };

      const previous = this.index.before(cluster);
      // Without sound nearby there is nothing to look for; a key frame must be found however far.
      const isHole = kind === 'audio' && cluster.time < from - MAX_INTERLEAVE;
      if (!previous || isHole) return { cluster: cluster.position, position: 0 };
      end = cluster.position;
      cluster = previous;
    }
  }
}

/**
 * The first packet only prepares a Vorbis decoder: the first sound comes from the second one. Chromium
 * still stamps it with the time of the first, which would make everything after a seek one packet early.
 */
async function* relabelFirst(packets: AsyncIterable<EncodedPacket>): AsyncGenerator<EncodedPacket> {
  let first: EncodedPacket | null = null;
  let isFirst = true;
  for await (const packet of packets) {
    if (isFirst) {
      isFirst = false;
      first = packet;
      continue;
    }
    if (first) yield { ...first, timestamp: packet.timestamp };
    first = null;
    yield packet;
  }
  if (first) yield first;
}

/** Reads elements through a window, so that small elements do not each cost a read. */
class ElementReader {
  private window: Uint8Array = new Uint8Array(0);
  private windowStart = 0;

  constructor(
    private readonly source: ByteSource,
    private readonly signal?: AbortSignal,
  ) {}

  /** Null at `end`. */
  async header(position: number, end: number, readAhead: number): Promise<ElementHeader | null> {
    if (position >= end) return null;
    const bytes = await this.load(position, Math.min(MAX_HEADER_SIZE, end - position), readAhead);
    return readHeader(bytes, 0);
  }

  async bytes(position: number, length: number, readAhead = 0): Promise<Uint8Array> {
    if (length > MAX_ELEMENT_SIZE) throw corrupt('WebM element is too large');
    const bytes = await this.load(position, length, readAhead);
    if (bytes.length < length) throw corrupt('The file is cut off');
    return bytes;
  }

  /** The result is shorter than asked only at the end of the file. */
  private async load(position: number, length: number, readAhead: number): Promise<Uint8Array> {
    this.signal?.throwIfAborted();
    const end = Math.min(position + length, this.source.size);
    if (position < this.windowStart || end > this.windowStart + this.window.length) {
      this.window = await this.source.read(position, Math.max(length, readAhead), this.signal);
      this.windowStart = position;
    }
    const start = position - this.windowStart;
    return this.window.subarray(start, start + length);
  }
}

async function readSegment(source: ByteSource, signal?: AbortSignal): Promise<Segment> {
  const reader = new ElementReader(source, signal);
  const headerReadAhead = 4096;

  const ebml = await reader.header(0, source.size, headerReadAhead);
  if (ebml?.id !== EbmlId.Header || ebml.size === UNKNOWN_SIZE) throw corrupt('Not a WebM file');
  for (const { id, data } of children(await reader.bytes(ebml.headerSize, ebml.size))) {
    const isOther = id === EbmlId.DocType && !['webm', 'matroska'].includes(readString(data));
    if (isOther) throw new MediaError('unsupported', 'Not a WebM file');
  }

  let position = ebml.headerSize + ebml.size;
  let header = await reader.header(position, source.size, headerReadAhead);
  while (header && header.id !== EbmlId.Segment) {
    if (header.size === UNKNOWN_SIZE) throw corrupt('The file has no WebM segment');
    position += header.headerSize + header.size;
    header = await reader.header(position, source.size, headerReadAhead);
  }
  if (!header) throw corrupt('The file has no WebM segment');

  const start = position + header.headerSize;
  // A file that was cut off is readable up to where it ends.
  const end =
    header.size === UNKNOWN_SIZE ? source.size : Math.min(start + header.size, source.size);

  const wanted: ReadonlySet<number> = new Set([EbmlId.Info, EbmlId.Tracks, EbmlId.Cues]);
  const found = new Map<number, Uint8Array>();
  const seeks = new Map<number, number>();
  const readWanted = async (at: number, { id, headerSize, size }: ElementHeader) => {
    const isWanted = (wanted.has(id) || id === EbmlId.SeekHead) && !found.has(id);
    if (!isWanted) return;
    if (size === UNKNOWN_SIZE) throw corrupt('WebM header of unknown size');
    // A copy, so that the settings kept from it do not keep the whole read window.
    const data = (await reader.bytes(at + headerSize, size)).slice();
    if (id === EbmlId.SeekHead) readSeekHead(data, start, seeks);
    else found.set(id, data);
  };

  let firstCluster = end;
  for (position = start; ;) {
    header = await reader.header(position, end, headerReadAhead);
    if (!header) break;
    if (header.id === EbmlId.Cluster) {
      firstCluster = position;
      break;
    }
    await readWanted(position, header);
    if (header.size === UNKNOWN_SIZE) throw corrupt('WebM element of unknown size');
    position += header.headerSize + header.size;
  }
  // Whatever was not in front of the clusters is usually behind them. Map iteration also visits
  // entries added by a second SeekHead.
  for (const [at, id] of seeks) {
    if (at < firstCluster || at >= end || found.has(id)) continue;
    const target = await reader.header(at, end, headerReadAhead);
    if (target?.id === id) await readWanted(at, target);
  }

  const info = new Map<number, Uint8Array>();
  for (const { id, data } of children(found.get(EbmlId.Info) ?? new Uint8Array(0))) {
    info.set(id, data);
  }
  const scale = info.get(EbmlId.TimestampScale);
  const nanoseconds = scale ? readUint(scale) : 1_000_000;
  if (nanoseconds === 0) throw corrupt('Invalid WebM time scale');
  const timestampScale = nanoseconds / 1000;
  const duration = readFloat(info.get(EbmlId.Duration) ?? new Uint8Array(0));

  const tracks = found.get(EbmlId.Tracks);
  if (!tracks) throw corrupt('The file has no WebM tracks');
  const { video, audio } = readTracks(tracks);
  const cueData = found.get(EbmlId.Cues);
  return {
    start,
    end,
    firstCluster,
    timestampScale,
    duration:
      duration > 0 && Number.isFinite(duration) ? Math.round(duration * timestampScale) : null,
    video,
    audio,
    cues: cueData ? readCues(cueData, video.number, start, timestampScale) : null,
  };
}

function readSeekHead(data: Uint8Array, segmentStart: number, seeks: Map<number, number>): void {
  for (const entry of children(data)) {
    if (entry.id !== EbmlId.Seek) continue;
    let target: number | null = null;
    let position: number | null = null;
    for (const child of children(entry.data)) {
      if (child.id === EbmlId.SeekId) target = readId(child.data, 0).value;
      if (child.id === EbmlId.SeekPosition) position = readUint(child.data);
    }
    if (target !== null && position !== null) seeks.set(segmentStart + position, target);
  }
}

/** Null when no cue belongs to the track. */
function readCues(
  data: Uint8Array,
  track: number,
  segmentStart: number,
  timestampScale: number,
): ClusterRef[] | null {
  const cues: ClusterRef[] = [];
  for (const point of children(data)) {
    if (point.id !== EbmlId.CuePoint) continue;
    let time = 0;
    for (const child of children(point.data)) {
      if (child.id === EbmlId.CueTime) time = readUint(child.data) * timestampScale;
      if (child.id !== EbmlId.CueTrackPositions) continue;
      let cueTrack = 0;
      let position: number | null = null;
      for (const field of children(child.data)) {
        if (field.id === EbmlId.CueTrack) cueTrack = readUint(field.data);
        if (field.id === EbmlId.CueClusterPosition) position = segmentStart + readUint(field.data);
      }
      if (cueTrack === track && position !== null) cues.push({ position, time });
    }
  }
  cues.sort((a, b) => a.time - b.time || a.position - b.position);
  return cues.length > 0 ? cues : null;
}

function readTracks(data: Uint8Array): { video: Track; audio: Track | null } {
  const VIDEO = 1;
  const AUDIO = 2;
  const first = new Map<number, Track>();
  for (const entry of children(data)) {
    if (entry.id !== EbmlId.TrackEntry) continue;
    const fields = new Map<number, Uint8Array>();
    for (const child of children(entry.data)) fields.set(child.id, child.data);
    const uint = (id: number) => readUint(fields.get(id) ?? new Uint8Array(0));

    const type = uint(EbmlId.TrackType);
    if ((type !== VIDEO && type !== AUDIO) || first.has(type)) continue;
    if (fields.has(EbmlId.ContentEncodings)) {
      throw new MediaError('unsupported', 'Compressed or encrypted WebM tracks are not supported');
    }
    const settings = new Map<number, Uint8Array>();
    const settingsData = fields.get(type === VIDEO ? EbmlId.Video : EbmlId.Audio);
    for (const child of children(settingsData ?? new Uint8Array(0))) {
      settings.set(child.id, child.data);
    }
    const codecId = readString(fields.get(EbmlId.CodecId) ?? new Uint8Array(0));
    const codecPrivate = fields.get(EbmlId.CodecPrivate) ?? null;
    first.set(type, {
      number: uint(EbmlId.TrackNumber),
      codecId,
      codecPrivate,
      defaultDuration: Math.round(uint(EbmlId.DefaultDuration) / 1000) || null,
      codecDelay: fields.has(EbmlId.CodecDelay)
        ? Math.round(uint(EbmlId.CodecDelay) / 1000)
        : opusPreSkip(codecId, codecPrivate),
      settings,
    });
  }
  const video = first.get(VIDEO);
  if (!video) throw new MediaError('unsupported', 'The file has no video');
  return { video, audio: first.get(AUDIO) ?? null };
}

/** Reads the packets of one track from a cluster on. */
class ClusterReader {
  constructor(
    private readonly source: ByteSource,
    private readonly segment: Segment,
  ) {}

  /** Groups are never empty. Stops at the first cluster at or after `end`. */
  async *read(
    kind: 'video' | 'audio',
    cluster: number,
    signal?: AbortSignal,
    end = Infinity,
  ): AsyncGenerator<PacketGroup> {
    const track = this.segment[kind];
    if (!track) return;
    const reader = new ElementReader(this.source, signal);
    let next: number | null = cluster;
    while (next !== null && next < end) {
      next = yield* this.readCluster(reader, next, track);
    }
  }

  /** Finds the next cluster without reading the blocks, when the file gives its size. */
  async next(
    cluster: number,
    signal?: AbortSignal,
  ): Promise<{ time: number; next: number | null }> {
    const reader = new ElementReader(this.source, signal);
    const { start, end } = await this.clusterBounds(reader, cluster, 256);
    let time = 0;
    let position = start;
    while (true) {
      const header = await reader.header(position, end ?? this.segment.end, 256);
      if (!header) break;
      if (header.id === EbmlId.ClusterTimestamp) {
        time = this.toMicroseconds(
          readUint(await reader.bytes(position + header.headerSize, header.size)),
        );
        if (end !== null) break;
      }
      if (end === null && TOP_LEVEL_IDS.has(header.id)) break;
      position = elementEnd(position, header, end ?? this.segment.end);
    }
    return { time, next: await this.findCluster(reader, end ?? position) };
  }

  private toMicroseconds(ticks: number): number {
    return Math.round(ticks * this.segment.timestampScale);
  }

  /** `end` is null for a cluster of unknown size. */
  private async clusterBounds(
    reader: ElementReader,
    cluster: number,
    readAhead: number,
  ): Promise<{ start: number; end: number | null }> {
    const header = await reader.header(cluster, this.segment.end, readAhead);
    if (header?.id !== EbmlId.Cluster) throw corrupt('Expected a WebM cluster');
    const start = cluster + header.headerSize;
    return { start, end: header.size === UNKNOWN_SIZE ? null : start + header.size };
  }

  private async *readCluster(
    reader: ElementReader,
    cluster: number,
    track: Track,
  ): AsyncGenerator<PacketGroup, number | null> {
    const bounds = await this.clusterBounds(reader, cluster, MAX_HEADER_SIZE);
    const end = bounds.end ?? this.segment.end;
    const readAhead = (position: number) => Math.min(READ_AHEAD, end - position);
    let clusterTicks = 0;
    let position = bounds.start;
    while (true) {
      const header = await reader.header(position, end, readAhead(position));
      if (!header || (bounds.end === null && TOP_LEVEL_IDS.has(header.id))) break;
      const { id, size } = header;
      const next = elementEnd(position, header, end);
      const start = position + header.headerSize;
      const load = () => reader.bytes(start, size, readAhead(start));

      let block: Block | null = null;
      if (id === EbmlId.ClusterTimestamp) clusterTicks = readUint(await load());
      else if (id === EbmlId.SimpleBlock) block = parseBlock(await load(), track.number);
      else if (id === EbmlId.BlockGroup) block = parseBlockGroup(await load(), track.number);

      if (block && block.frames.length > 0) {
        yield {
          position,
          clusterTime: this.toMicroseconds(clusterTicks),
          packets: this.toPackets(block, clusterTicks, track),
        };
      }
      position = next;
    }
    return this.findCluster(reader, position);
  }

  /** The first cluster at or after the top-level element at `position`. */
  private async findCluster(reader: ElementReader, position: number): Promise<number | null> {
    while (true) {
      const header = await reader.header(position, this.segment.end, MAX_HEADER_SIZE);
      if (!header) return null;
      if (header.id === EbmlId.Cluster) return position;
      position = elementEnd(position, header, Infinity);
    }
  }

  private toPackets(block: Block, clusterTicks: number, track: Track): EncodedPacket[] {
    const { frames } = block;
    const blockDuration =
      block.duration === null ? null : this.toMicroseconds(block.duration) / frames.length;
    let timestamp = this.toMicroseconds(clusterTicks + block.relativeTime) - track.codecDelay;
    return frames.map((frame) => {
      const duration =
        track.codecId === 'A_OPUS' ? opusDuration(frame) : (blockDuration ?? track.defaultDuration);
      const packet: EncodedPacket = {
        // A copy, so that a kept packet does not keep the whole read window.
        data: frame.slice(),
        timestamp: Math.round(timestamp),
        duration: duration === null ? null : Math.round(duration),
        isKey: isKeyFrame(frame, track.codecId, block.isKey),
      };
      timestamp += duration ?? 0;
      return packet;
    });
  }
}

/** Start positions of clusters: from the cues, or found by walking through the file as needed. */
class ClusterIndex {
  private readonly entries: ClusterRef[];
  /** The next cluster to look at; null when all are known. */
  private nextCluster: number | null;
  private walking: Promise<void> = Promise.resolve();

  constructor(
    private readonly clusters: ClusterReader,
    segment: Segment,
  ) {
    const first = segment.firstCluster < segment.end ? segment.firstCluster : null;
    if (segment.cues && first !== null) {
      this.entries = [{ position: first, time: -Infinity }, ...segment.cues];
      this.nextCluster = null;
    } else {
      this.entries = [];
      this.nextCluster = first;
    }
  }

  /** The last known cluster that starts at or before `time`. */
  async find(time: number, signal?: AbortSignal): Promise<ClusterRef> {
    // One walk at a time: video and audio are read in parallel and share the entries.
    const walk = this.walking.then(() => this.walkTo(time, signal));
    this.walking = walk.catch(() => undefined);
    await walk;
    const found = this.entries.filter((entry) => entry.time <= time).at(-1) ?? this.entries.at(0);
    if (!found) throw corrupt('The file has no WebM clusters');
    return found;
  }

  before(cluster: ClusterRef): ClusterRef | null {
    return this.entries.filter((entry) => entry.position < cluster.position).at(-1) ?? null;
  }

  private async walkTo(time: number, signal?: AbortSignal): Promise<void> {
    while (this.nextCluster !== null && (this.entries.at(-1)?.time ?? -Infinity) <= time) {
      const position = this.nextCluster;
      const cluster = await this.clusters.next(position, signal);
      this.entries.push({ position, time: cluster.time });
      this.nextCluster = cluster.next;
    }
  }
}

function elementEnd(position: number, header: ElementHeader, parentEnd: number): number {
  const end = position + header.headerSize + header.size;
  if (header.size === UNKNOWN_SIZE || end > parentEnd) throw corrupt('Invalid WebM element size');
  return end;
}

async function measureDuration(
  segment: Segment,
  clusters: ClusterReader,
  index: ClusterIndex,
  signal?: AbortSignal,
): Promise<number> {
  const last = await index.find(Infinity, signal);
  let duration = 0;
  for (const kind of ['video', 'audio'] as const) {
    if (!segment[kind]) continue;
    for await (const { packets } of clusters.read(kind, last.position, signal)) {
      const packet = packets[packets.length - 1];
      duration = Math.max(duration, packet.timestamp + (packet.duration ?? 0));
    }
  }
  return duration;
}

async function videoInfo(
  segment: Segment,
  clusters: ClusterReader,
  signal?: AbortSignal,
): Promise<VideoTrackInfo> {
  const { settings, codecId, codecPrivate } = segment.video;
  const uint = (id: number) => readUint(settings.get(id) ?? new Uint8Array(0));
  const codedWidth = uint(EbmlId.PixelWidth);
  const codedHeight = uint(EbmlId.PixelHeight);
  const croppedWidth = codedWidth - uint(EbmlId.PixelCropLeft) - uint(EbmlId.PixelCropRight);
  const croppedHeight = codedHeight - uint(EbmlId.PixelCropTop) - uint(EbmlId.PixelCropBottom);
  if (croppedWidth <= 0 || croppedHeight <= 0) throw corrupt('Invalid picture size');

  const displayInPixels = uint(EbmlId.DisplayUnit) === 0;
  const width = (displayInPixels && uint(EbmlId.DisplayWidth)) || croppedWidth;
  const height = (displayInPixels && uint(EbmlId.DisplayHeight)) || croppedHeight;
  const hasSquarePixels = width * croppedHeight === height * croppedWidth;

  const keyFrame = codecId === 'V_VP9' ? await firstVp9KeyFrame(segment, clusters, signal) : null;
  const colour = settings.get(EbmlId.Colour);
  // AV1 decoders find the colours in the video themselves.
  const hasColor = colour !== undefined || codecId !== 'V_AV1';

  return {
    kind: 'video',
    width,
    height,
    decoderConfig: {
      codec: keyFrame
        ? vp9CodecString(keyFrame, frameRate(segment.video))
        : videoCodecString(codecId, codecPrivate),
      codedWidth,
      codedHeight,
      ...(hasSquarePixels ? {} : { displayAspectWidth: width, displayAspectHeight: height }),
      ...(hasColor && {
        colorSpace: completeColorSpace(colour ? readColour(colour) : {}, keyFrame?.colorSpace),
      }),
    },
  };
}

function frameRate({ defaultDuration }: Track): number | null {
  return defaultDuration ? 1e6 / defaultDuration : null;
}

async function firstVp9KeyFrame(
  segment: Segment,
  clusters: ClusterReader,
  signal?: AbortSignal,
): Promise<Vp9KeyFrame> {
  if (segment.firstCluster < segment.end) {
    for await (const { packets } of clusters.read('video', segment.firstCluster, signal)) {
      const keyFrame = parseVp9KeyFrame(packets[0].data);
      if (keyFrame) return keyFrame;
    }
  }
  throw corrupt('The video has no key frame');
}

function videoCodecString(codecId: string, codecPrivate: Uint8Array | null): string {
  switch (codecId) {
    case 'V_VP8':
      return 'vp8';
    case 'V_AV1':
      return av1CodecString(codecPrivate);
    default:
      throw new MediaError('unsupported', `Video codec ${codecId} is not supported`);
  }
}

/** From the av1C record that Matroska keeps as codec private data. */
function av1CodecString(av1C: Uint8Array | null): string {
  if (!av1C || av1C.length < 4) throw corrupt('Invalid AV1 settings');
  const profile = av1C[1] >> 5;
  const level = String(av1C[1] & 0x1f).padStart(2, '0');
  const tier = av1C[2] & 0x80 ? 'H' : 'M';
  const bitDepth = av1C[2] & 0x40 ? (av1C[2] & 0x20 ? '12' : '10') : '08';
  return `av01.${profile}.${level}${tier}.${bitDepth}`;
}

function audioInfo({ codecId, codecPrivate, settings }: Track): AudioTrackInfo {
  const codec = codecId === 'A_OPUS' ? 'opus' : codecId === 'A_VORBIS' ? 'vorbis' : null;
  if (!codec) throw new MediaError('unsupported', `Audio codec ${codecId} is not supported`);
  if (!codecPrivate) throw corrupt('The sound has no codec settings');
  const frequency = settings.get(EbmlId.SamplingFrequency);
  // Opus always decodes to 48 kHz; the file may name the rate of the original recording.
  const sampleRate = codec === 'opus' ? 48_000 : frequency ? readFloat(frequency) : 8_000;
  const channels = readUint(settings.get(EbmlId.Channels) ?? Uint8Array.of(1));
  if (!(sampleRate > 0) || channels < 1) throw corrupt('Invalid sound settings');
  // Matroska keeps the three Vorbis headers in the same laced form that WebCodecs expects.
  const description = codecPrivate.slice();
  // The pre-skip in the OpusHead: packet timestamps already account for it through the codec delay,
  // and a decoder would drop those samples again after every seek.
  if (codec === 'opus') description.fill(0, 10, 12);
  return {
    kind: 'audio',
    sampleRate,
    channels,
    decoderConfig: { codec, sampleRate, numberOfChannels: channels, description },
  };
}

/**
 * Microseconds. Writers without CodecDelay leave the delay only in the OpusHead, whose pre-skip is
 * removed from the decoder settings below.
 */
function opusPreSkip(codecId: string, codecPrivate: Uint8Array | null): number {
  if (codecId !== 'A_OPUS' || !codecPrivate || codecPrivate.length < 12) return 0;
  const preSkip = codecPrivate[10] + codecPrivate[11] * 256;
  return Math.round((preSkip * 1e6) / 48_000);
}

/** The frame itself is more reliable than the flag in the container. */
function isKeyFrame(frame: Uint8Array, codecId: string, flag: boolean): boolean {
  switch (codecId) {
    case 'V_VP9':
      return parseVp9KeyFrame(frame) !== null;
    case 'V_VP8':
      return frame.length > 0 && (frame[0] & 1) === 0;
    case 'V_AV1':
      return flag;
    default:
      return true;
  }
}

/** Microseconds, from the first byte of the packet (RFC 6716, section 3.1). */
function opusDuration(packet: Uint8Array): number | null {
  if (packet.length === 0) return null;
  const config = packet[0] >> 3;
  const frameDuration =
    config < 12
      ? [10_000, 20_000, 40_000, 60_000][config & 3]
      : config < 16
        ? [10_000, 20_000][config & 1]
        : [2_500, 5_000, 10_000, 20_000][config & 3];
  const countCode = packet[0] & 3;
  const frameCount = countCode === 0 ? 1 : countCode < 3 ? 2 : (packet[1] ?? 0) & 0x3f;
  return frameDuration * frameCount;
}
