import { OUTPUT_SAMPLE_RATE } from '../audio/clip-audio';
import { StereoChunk } from '../audio/stereo-buffer';
import { WebmMuxerOptions } from '../media/webm-muxer';
import { encoderFailure } from './encoder';

export const OPUS_CONFIG: AudioEncoderConfig = {
  codec: 'opus',
  sampleRate: OUTPUT_SAMPLE_RATE,
  numberOfChannels: 2,
  bitrate: 160_000,
};

/** The file's header needs the encoder's settings, which come with its first packet. */
export async function audioTrackOptions(): Promise<NonNullable<WebmMuxerOptions['audio']>> {
  const frames = OUTPUT_SAMPLE_RATE / 50;
  const silence = toAudioData([new Float32Array(frames), new Float32Array(frames)], 0);
  let header: Uint8Array | null = null;
  const encoder = new AudioEncoder({
    output: (_, metadata) => {
      const description = metadata?.decoderConfig?.description;
      if (description) header = copyBytes(description);
    },
    error: () => undefined,
  });
  try {
    encoder.configure(OPUS_CONFIG);
    encoder.encode(silence);
    await encoder.flush();
  } catch (error) {
    throw encoderFailure(error);
  } finally {
    silence.close();
    if (encoder.state !== 'closed') encoder.close();
  }
  const codecPrivate = header ?? opusHeader();
  const preSkip = codecPrivate[10] + codecPrivate[11] * 256;
  return {
    sampleRate: OUTPUT_SAMPLE_RATE,
    channels: 2,
    codecPrivate,
    codecDelay: (preSkip * 1e6) / OUTPUT_SAMPLE_RATE,
  };
}

/** For browsers that do not give one: stereo, 48 kHz, and the usual 312 samples to skip. */
function opusHeader(): Uint8Array {
  const magic = [...'OpusHead'].map((char) => char.charCodeAt(0));
  return Uint8Array.of(...magic, 1, 2, 0x38, 0x01, 0x80, 0xbb, 0, 0, 0, 0, 0);
}

function copyBytes(data: AllowSharedBufferSource): Uint8Array {
  return ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
    : new Uint8Array(data).slice();
}

/** `position` counts samples from the start of the result. */
export function toAudioData([left, right]: StereoChunk, position: number): AudioData {
  const data = new Float32Array(left.length * 2);
  data.set(left);
  data.set(right, left.length);
  return new AudioData({
    format: 'f32-planar',
    sampleRate: OUTPUT_SAMPLE_RATE,
    numberOfChannels: 2,
    numberOfFrames: left.length,
    timestamp: Math.round((position * 1e6) / OUTPUT_SAMPLE_RATE),
    data,
  });
}
