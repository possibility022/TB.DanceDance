import { OUTPUT_SAMPLE_RATE } from '../audio/clip-audio';
import { StereoChunk } from '../audio/stereo-buffer';
import { MediaDemuxer } from '../media/media-types';
import { WebmMuxer } from '../media/webm-muxer';
import { Clip, EditorProject } from '../model/project';
import { outputSize } from '../model/timeline';
import { drawFrame } from '../render/compositor';
import { clipSound } from './clip-sound';
import { Encoder } from './encoder';
import { completeFrameColors } from './frame-colors';
import { ExportError } from './messages';
import {
  audioTrackOptions,
  endPadding,
  OPUS_CONFIG,
  OpusTrackOptions,
  packetClock,
  toAudioData,
} from './opus';
import { Pace } from './pace';
import { frameCount, schedule, sourceTimeOf } from './schedule';
import { checkExportSupport, VideoCodec, videoEncoderConfig } from './support';
import { VideoFrameReader } from './video-frames';

const KEY_FRAME_SECONDS = 2;
const MAX_QUEUED_FRAMES = 4;
const MAX_QUEUED_SOUNDS = 16;
/** Each open source keeps a part of its file in memory. */
const MAX_OPEN_SOURCES = 3;

export interface ExportDeps {
  openSource(sourceId: string, signal: AbortSignal): Promise<MediaDemuxer>;
}

export interface ExportOptions {
  /** 0..1, called for every frame. */
  readonly onProgress?: (progress: number) => void;
  readonly signal?: AbortSignal;
}

interface Context {
  readonly project: EditorProject;
  readonly openSource: (sourceId: string) => Promise<MediaDemuxer>;
  readonly muxer: WebmMuxer;
  readonly pace: Pace;
  readonly signal: AbortSignal;
}

/** Renders the project to a WebM file. Nothing larger than a few frames is kept decoded. */
export async function exportProject(
  project: EditorProject,
  deps: ExportDeps,
  { onProgress, signal }: ExportOptions = {},
): Promise<Blob> {
  signal?.throwIfAborted();
  if (frameCount(project) === 0) throw new ExportError('unknown', 'The project is empty');
  const support = await checkExportSupport(project.output);
  if (!support.supported) throw new ExportError('unsupported', support.reason);
  const codec = support.videoCodec;
  const audio =
    support.audio && project.clips.some((clip) => isAudible(project, clip))
      ? await audioTrackOptions()
      : undefined;

  const muxer = new WebmMuxer({
    video: { codec, ...outputSize(project.output), frameRate: project.output.fps },
    audio,
    creationTime: recordedDate(project),
  });
  // When one track fails the other one has to stop too.
  const stop = new AbortController();
  const anySignal = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
  const context: Context = {
    project,
    openSource: sourceCache(deps, anySignal),
    muxer,
    pace: new Pace(!!audio),
    signal: anySignal,
  };

  const work = [
    writeVideo(context, codec, onProgress),
    ...(audio ? [writeAudio(context, audio)] : []),
  ];
  try {
    await Promise.all(work);
  } catch (error) {
    stop.abort(error);
    context.pace.stop();
    await Promise.allSettled(work);
    signal?.throwIfAborted();
    throw error;
  }
  return muxer.finalize();
}

async function writeVideo(
  { project, openSource, muxer, pace, signal }: Context,
  codec: VideoCodec,
  onProgress?: (progress: number) => void,
): Promise<void> {
  const { fps } = project.output;
  const total = frameCount(project);
  const size = outputSize(project.output);
  const ctx = new OffscreenCanvas(size.width, size.height).getContext('2d', { alpha: false });
  if (!ctx) throw new ExportError('unknown', 'The browser gave no canvas to draw on');

  let written = 0;
  const encoder = new Encoder(
    (output, error) =>
      new VideoEncoder({
        output: (chunk, metadata) => {
          const colorSpace = metadata?.decoderConfig?.colorSpace;
          if (colorSpace) muxer.setVideoColorSpace(colorSpace);
          output(chunk);
        },
        error,
      }),
    (packet) => {
      const trueColors = codec === 'vp9' && packet.isKey ? completeFrameColors(packet.data) : null;
      if (trueColors) muxer.setVideoColorSpace(trueColors);
      muxer.addVideo(packet);
      onProgress?.(++written / total);
    },
    MAX_QUEUED_FRAMES,
  );
  let reader: VideoFrameReader | null = null;
  let readerSource = '';
  try {
    encoder.use((e) => e.configure(videoEncoderConfig(codec, project.output)));
    let lastKeyFrame = 0;
    for (const slot of schedule(project, fps)) {
      const { clip, from, to } = slot;
      const sourceAt = (frame: number) => sourceTimeOf(slot, frame, fps);
      const demuxer = await openSource(clip.sourceId);
      if (!reader || readerSource !== clip.sourceId) {
        reader?.close();
        reader = new VideoFrameReader(demuxer, signal);
        readerSource = clip.sourceId;
      }
      await reader.seek(sourceAt(from) * 1e6);

      for (let n = from; n < to; n++) {
        const sourceTime = sourceAt(n);
        const image = await reader.frameAt(sourceTime * 1e6, (clip.speed * 1e6) / fps);
        const { width: sourceWidth, height: sourceHeight } = demuxer.video;
        drawFrame(ctx, { output: size, image, sourceWidth, sourceHeight, clip, sourceTime });

        const keyFrame = n === from || n - lastKeyFrame >= KEY_FRAME_SECONDS * fps;
        if (keyFrame) lastKeyFrame = n;
        const timestamp = Math.round((n * 1e6) / fps);
        const duration = Math.round(((n + 1) * 1e6) / fps) - timestamp;
        const frame = new VideoFrame(ctx.canvas, { timestamp, duration });
        try {
          encoder.use((e) => e.encode(frame, { keyFrame }));
        } finally {
          frame.close();
        }
        await encoder.room();
        await pace.advance('video', n / fps, signal);
      }
    }
    await encoder.finish();
    muxer.endVideo();
    pace.end('video');
  } finally {
    reader?.close();
    encoder.close();
  }
}

async function writeAudio(
  { project, openSource, muxer, pace, signal }: Context,
  options: OpusTrackOptions,
): Promise<void> {
  const slots = schedule(project, OUTPUT_SAMPLE_RATE);
  const toFileTime = packetClock(slots[slots.length - 1].to, options);
  const encoder = new Encoder(
    (output, error) => new AudioEncoder({ output, error }),
    (packet) => {
      const timed = toFileTime(packet);
      if (timed) muxer.addAudio(timed);
    },
    MAX_QUEUED_SOUNDS,
  );
  let written = 0;
  const write = async (sound: StereoChunk) => {
    const data = toAudioData(sound, written);
    written += sound[0].length;
    try {
      encoder.use((e) => e.encode(data));
    } finally {
      data.close();
    }
    await encoder.room();
    await pace.advance('audio', written / OUTPUT_SAMPLE_RATE, signal);
  };
  try {
    encoder.use((e) => e.configure(OPUS_CONFIG));
    for (const { clip, from, to } of slots) {
      const demuxer = isAudible(project, clip) ? await openSource(clip.sourceId) : null;
      for await (const sound of clipSound(demuxer, clip, to - from, signal)) {
        signal.throwIfAborted();
        if (sound[0].length > 0) await write(sound);
      }
    }
    await write(endPadding());
    await encoder.finish();
    muxer.endAudio();
    pace.end('audio');
  } finally {
    encoder.close();
  }
}

function isAudible({ sources }: EditorProject, clip: Clip): boolean {
  const source = sources.find(({ id }) => id === clip.sourceId);
  return !clip.muted && clip.volume > 0 && source?.hasAudio === true;
}

function recordedDate({ clips, sources }: EditorProject): Date | undefined {
  const recordedAt = sources.find(({ id }) => id === clips[0].sourceId)?.recordedAt;
  const date = new Date(recordedAt ?? NaN);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Opens each source once and keeps the last few. Sound and picture share them. */
function sourceCache(deps: ExportDeps, signal: AbortSignal) {
  const open = new Map<string, Promise<MediaDemuxer>>();
  return (sourceId: string): Promise<MediaDemuxer> => {
    const demuxer = open.get(sourceId) ?? deps.openSource(sourceId, signal);
    open.delete(sourceId);
    open.set(sourceId, demuxer);
    if (open.size > MAX_OPEN_SOURCES) {
      const [oldest] = open.keys();
      open.delete(oldest);
    }
    return demuxer;
  };
}
