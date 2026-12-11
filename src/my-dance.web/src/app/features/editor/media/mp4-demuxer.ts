import {
  AudioTrackInfo,
  ByteSource,
  EncodedPacket,
  MediaDemuxer,
  VideoTrackInfo,
} from './media-types';
import {
  boxesIn,
  corrupt,
  findBox,
  fourCc,
  fragmented,
  readMoov,
  requireBox,
  uint64,
  unsupported,
} from './mp4-boxes';
import { readAudioFormat, readVideoFormat } from './mp4-codecs';
import { readSampleTable, SampleTable, usedDescription } from './mp4-samples';

/** Samples this close together are read in one go, together with the other track's data between them. */
const MAX_GAP_BYTES = 64 * 1024;
const MAX_READ_BYTES = 1024 * 1024;

interface Track<Info> {
  readonly info: Info;
  readonly samples: SampleTable;
  /** Where the track's presentation ends, in microseconds. */
  readonly end: number;
}

interface Edit {
  readonly start: number;
  readonly delay: number;
  readonly end: number;
}

/** Reads progressive MP4 and MOV files: everything is in one index box, before or after the media. */
export class Mp4Demuxer implements MediaDemuxer {
  readonly container = 'mp4';
  readonly duration: number;
  readonly video: VideoTrackInfo;
  readonly audio: AudioTrackInfo | null;

  private constructor(
    private readonly source: ByteSource,
    private readonly videoTrack: Track<VideoTrackInfo>,
    private readonly audioTrack: Track<AudioTrackInfo> | null,
  ) {
    this.video = videoTrack.info;
    this.audio = audioTrack?.info ?? null;
    this.duration = Math.max(videoTrack.end, audioTrack?.end ?? 0);
  }

  static async open(source: ByteSource, signal?: AbortSignal): Promise<MediaDemuxer> {
    try {
      const moov = await readMoov(source, signal);
      const { video, audio } = readTracks(moov, source.size);
      return new Mp4Demuxer(source, video, audio);
    } catch (error) {
      // DataView throws this when a value lies outside its box.
      if (error instanceof RangeError) throw corrupt('a part is too short');
      throw error;
    }
  }

  async *packets(
    kind: 'video' | 'audio',
    from: number,
    to: number,
    signal?: AbortSignal,
  ): AsyncGenerator<EncodedPacket> {
    signal?.throwIfAborted();
    const track = kind === 'video' ? this.videoTrack : this.audioTrack;
    if (!track) return;
    const { offsets, sizes, timestamps, durations, keys } = track.samples;
    const last = lastSample(track, to);

    let next = firstSample(track, from);
    while (next <= last) {
      const readStart = offsets[next];
      const batchEnd = endOfBatch(track.samples, next, last);
      const length = offsets[batchEnd - 1] + sizes[batchEnd - 1] - readStart;
      const bytes = await this.source.read(readStart, length, signal);
      if (bytes.length < length) throw corrupt('it is cut off');

      for (; next < batchEnd; next++) {
        signal?.throwIfAborted();
        const start = offsets[next] - readStart;
        yield {
          data: bytes.subarray(start, start + sizes[next]),
          timestamp: timestamps[next],
          duration: durations[next],
          isKey: keys[next] === 1,
        };
      }
      signal?.throwIfAborted();
    }
  }
}

function firstSample({ info, samples }: Track<VideoTrackInfo | AudioTrackInfo>, from: number) {
  const { count, timestamps, keys } = samples;
  let sample = count - 1;
  while (sample >= 0 && !(keys[sample] && timestamps[sample] <= from)) sample--;
  if (sample < 0) return keys.indexOf(1);

  // The first audible packet overlaps with the hidden one before it, and sounds wrong without it.
  if (info.kind === 'audio' && sample > 0 && timestamps[sample - 1] < 0) return sample - 1;
  return sample;
}

/** The last sample in decode order that is shown at or before `to`; with B-frames later ones can come first. */
function lastSample({ samples, end }: Track<unknown>, to: number): number {
  let sample = samples.count - 1;
  while (sample >= 0 && (samples.timestamps[sample] > to || samples.timestamps[sample] >= end)) {
    sample--;
  }
  return sample;
}

/** Index after the last sample that fits in one read starting at sample `first`. */
function endOfBatch({ offsets, sizes }: SampleTable, first: number, last: number): number {
  let end = first + 1;
  for (; end <= last; end++) {
    const gap = offsets[end] - (offsets[end - 1] + sizes[end - 1]);
    const length = offsets[end] + sizes[end] - offsets[first];
    if (gap < 0 || gap > MAX_GAP_BYTES || length > MAX_READ_BYTES) break;
  }
  return end;
}

function readTracks(moov: DataView, fileSize: number) {
  if (findBox(moov, 'mvex')) throw fragmented();
  if (findBox(moov, 'cmov')) throw unsupported('MOV files with a packed index are not supported.');
  const movieTimescale = readTimescale(requireBox(moov, 'mvhd'));

  let video: Track<VideoTrackInfo> | null = null;
  let audio: Track<AudioTrackInfo> | null = null;
  const unknownCodecs: string[] = [];

  for (const trak of playableTracks(moov)) {
    const mdia = requireBox(trak, 'mdia');
    const handler = fourCc(requireBox(mdia, 'hdlr'), 8);
    const isVideo = handler === 'vide' && !video;
    const isAudio = handler === 'soun' && !audio;
    if (!isVideo && !isAudio) continue;

    const stbl = requireBox(requireBox(mdia, 'minf'), 'stbl');
    const stsd = requireBox(stbl, 'stsd');
    const entries = [...boxesIn(stsd, 8)];
    const entry = entries[usedDescription(stbl, entries.length)];
    if (!entry) throw corrupt('a track has no format');

    const readTrack = <Info>(info: Info): Track<Info> | null => {
      const timescale = readTimescale(requireBox(mdia, 'mdhd'));
      const edit = readEdit(trak, movieTimescale);
      const samples = readSampleTable(stbl, { timescale, ...edit }, fileSize);
      const end = Math.min(edit.end, endOfSamples(samples));
      return end > 0 ? { info, samples, end } : null;
    };

    if (isVideo) {
      const info = readVideoFormat(entry);
      if (info) video = readTrack(info);
      else unknownCodecs.push(entry.type);
    } else {
      const info = readAudioFormat(entry, stsd.getUint8(0));
      if (info) audio = readTrack(info);
    }
  }

  if (!video) {
    throw unsupported(
      unknownCodecs.length
        ? `This video format (${unknownCodecs.join(', ')}) is not supported.`
        : 'This file has no video.',
    );
  }
  return { video, audio };
}

/** Tracks that are switched on come first; the others are alternatives for them. */
function playableTracks(moov: DataView): DataView[] {
  const on: DataView[] = [];
  const off: DataView[] = [];
  for (const { type, body } of boxesIn(moov)) {
    if (type === 'trak') (requireBox(body, 'tkhd').getUint8(3) & 1 ? on : off).push(body);
  }
  return [...on, ...off];
}

/** The movie header and the media header keep it in the same place. */
function readTimescale(header: DataView): number {
  const timescale = header.getUint32(header.getUint8(0) === 1 ? 20 : 12);
  if (timescale === 0) throw corrupt('a time unit is missing');
  return timescale;
}

/**
 * Edit lists say which part of the track is shown, and when. Writers use them to hide encoder priming and B-frame
 * delay, to start a track late, and to trim. Anything beyond that is really an edited movie.
 */
function readEdit(trak: DataView, movieTimescale: number): Edit {
  const edts = findBox(trak, 'edts');
  const elst = edts && findBox(edts, 'elst');
  const toMicros = 1e6 / movieTimescale;
  let delay = 0;
  let edit: Edit | null = null;

  const long = elst?.getUint8(0) === 1;
  const entryBytes = long ? 20 : 12;
  const count = elst?.getUint32(4) ?? 0;
  for (let i = 0; elst && i < count; i++) {
    const at = 8 + i * entryBytes;
    const length = (long ? uint64(elst, at) : elst.getUint32(at)) * toMicros;
    const start = long ? Number(elst.getBigInt64(at + 8)) : elst.getInt32(at + 4);
    const rate = elst.getInt32(at + entryBytes - 4);

    if (start < 0) {
      // Only empty time before the media matters; after it there is nothing left to show.
      if (!edit) delay += length;
    } else if (edit || rate !== 0x10000) {
      throw unsupported('MP4 files that contain a list of cuts are not supported.');
    } else {
      // A length of zero means "up to the end".
      edit = { start, delay, end: length ? Math.round(delay + length) : Infinity };
    }
  }
  return edit ?? { start: 0, delay, end: Infinity };
}

function endOfSamples({ count, timestamps, durations }: SampleTable): number {
  let end = 0;
  for (let i = 0; i < count; i++) end = Math.max(end, timestamps[i] + durations[i]);
  return end;
}
