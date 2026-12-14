import { EditorProject, OutputSettings } from '../model/project';
import { outputSize, projectDuration } from '../model/timeline';
import { OPUS_CONFIG } from './opus';

export type VideoCodec = 'vp9' | 'vp8';

export type ExportSupport =
  | { readonly supported: true; readonly videoCodec: VideoCodec; readonly audio: boolean }
  | { readonly supported: false; readonly reason: string };

const DEFAULT_OUTPUT: OutputSettings = { aspect: '16:9', quality: 720, fps: 30 };

/** Levels from the VP9 specification that cover our sizes: largest picture, and pixels per second. */
const VP9_LEVELS = [
  { name: '31', pixels: 983_040, rate: 36_864_000 },
  { name: '40', pixels: 2_228_224, rate: 83_558_400 },
  { name: '41', pixels: 2_228_224, rate: 160_432_128 },
];

export function videoCodecString(codec: VideoCodec, output: OutputSettings): string {
  if (codec === 'vp8') return 'vp8';
  const { width, height } = outputSize(output);
  const pixels = width * height;
  const level =
    VP9_LEVELS.find((l) => pixels <= l.pixels && pixels * output.fps <= l.rate) ?? VP9_LEVELS[2];
  return `vp09.00.${level.name}.08`;
}

/** High, because the converter encodes the result again. */
export function videoBitrate(output: OutputSettings): number {
  const { width, height } = outputSize(output);
  const [wide, wideHeight] = output.quality === 1080 ? [1920, 1080] : [1280, 720];
  const widescreenRate = output.quality === 1080 ? 8_000_000 : 5_000_000;
  const area = (width * height) / (wide * wideHeight);
  return Math.round(widescreenRate * area * (output.fps === 60 ? 1.5 : 1));
}

export function videoEncoderConfig(codec: VideoCodec, output: OutputSettings): VideoEncoderConfig {
  return {
    codec: videoCodecString(codec, output),
    ...outputSize(output),
    bitrate: videoBitrate(output),
    framerate: output.fps,
    latencyMode: 'quality',
  };
}

/** Expected size of the result in bytes. Quiet pictures make it smaller. */
export function estimateSize(project: EditorProject): number {
  const bitrate = videoBitrate(project.output) + (OPUS_CONFIG.bitrate ?? 0);
  return Math.round((projectDuration(project) * bitrate) / 8);
}

/** With `audio: false` the result has no sound, which the user should know before starting. */
export async function checkExportSupport(output = DEFAULT_OUTPUT): Promise<ExportSupport> {
  const needed = ['Worker', 'OffscreenCanvas', 'VideoDecoder', 'VideoEncoder', 'AudioDecoder'];
  const missing = needed.filter((name) => !(name in globalThis));
  if (missing.length > 0) {
    return { supported: false, reason: `This browser has no ${missing.join(', ')}.` };
  }
  for (const videoCodec of ['vp9', 'vp8'] as const) {
    const config = videoEncoderConfig(videoCodec, output);
    if (await isSupported(() => VideoEncoder.isConfigSupported(config))) {
      const audio =
        'AudioEncoder' in globalThis &&
        (await isSupported(() => AudioEncoder.isConfigSupported(OPUS_CONFIG)));
      return { supported: true, videoCodec, audio };
    }
  }
  return { supported: false, reason: 'This browser cannot write WebM video of this size.' };
}

async function isSupported(check: () => Promise<{ supported?: boolean }>): Promise<boolean> {
  try {
    return (await check()).supported === true;
  } catch {
    // Thrown for a configuration the browser does not even understand.
    return false;
  }
}
