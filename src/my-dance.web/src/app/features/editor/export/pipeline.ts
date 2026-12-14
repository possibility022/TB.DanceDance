import { OUTPUT_SAMPLE_RATE } from '../audio/clip-audio';
import { StereoChunk } from '../audio/stereo-buffer';
import { WebmMuxer } from '../media/webm-muxer';
import { Clip, EditorProject } from '../model/project';
import { outputSize } from '../model/timeline';
import { drawFrame } from '../render/compositor';
import { Size } from '../render/geometry';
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
import { SourceCache, SourceDeps } from './source-cache';
import { VideoFrameReader } from './video-frames';

const KEY_FRAME_SECONDS = 2;
const MAX_QUEUED_FRAMES = 4;
const MAX_QUEUED_SOUNDS = 16;
export type ExportDeps = SourceDeps;

export interface ExportOptions {
  /** 0..1, called for every frame. */
  readonly onProgress?: (progress: number) => void;
  readonly signal?: AbortSignal;
}

interface Context {
  readonly project: EditorProject;
  readonly sources: SourceCache;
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
    sources: new SourceCache(deps, anySignal, sourceUses(project, !!audio)),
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
  { project, sources, muxer, pace, signal }: Context,
  codec: VideoCodec,
  onProgress?: (progress: number) => void,
): Promise<void> {
  const { fps } = project.output;
  const total = frameCount(project);
  const size = outputSize(project.output);
  const ctx = exportContext(size);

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
      const demuxer = await sources.use(clip.sourceId);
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
      sources.release(clip.sourceId);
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
  { project, sources, muxer, pace, signal }: Context,
  options: OpusTrackOptions,
): Promise<void> {
  const slots = schedule(project, OUTPUT_SAMPLE_RATE);
  // Rounded to whole frames, the picture can end a little before the timeline.
  const pictureFrames = Math.round((frameCount(project) * OUTPUT_SAMPLE_RATE) / project.output.fps);
  const toFileTime = packetClock(Math.min(slots[slots.length - 1].to, pictureFrames), options);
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
      const audible = isAudible(project, clip);
      const demuxer = audible ? await sources.use(clip.sourceId) : null;
      for await (const sound of clipSound(demuxer, clip, to - from, signal)) {
        signal.throwIfAborted();
        if (sound[0].length > 0) await write(sound);
      }
      if (audible) sources.release(clip.sourceId);
    }
    await write(endPadding());
    await encoder.finish();
    muxer.endAudio();
    pace.end('audio');
  } finally {
    encoder.close();
  }
}

export function exportContext({ width, height }: Size): OffscreenCanvasRenderingContext2D {
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { alpha: false });
  if (!ctx) throw new ExportError('unknown', 'The browser gave no canvas to draw on');
  // 'low' makes moiré from 4K to 720p in Chromium. 'medium' costs nothing measurable; 'high' costs
  // up to 7 times as much in WebKit and looks no better.
  ctx.imageSmoothingQuality = 'medium';
  return ctx;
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

/** How often each track asks for each source: once per clip. */
function sourceUses(project: EditorProject, withAudio: boolean): Map<string, number> {
  const uses = new Map<string, number>();
  for (const clip of project.clips) {
    const count = withAudio && isAudible(project, clip) ? 2 : 1;
    uses.set(clip.sourceId, (uses.get(clip.sourceId) ?? 0) + count);
  }
  return uses;
}
