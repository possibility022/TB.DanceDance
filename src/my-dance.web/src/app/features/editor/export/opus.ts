import { OUTPUT_SAMPLE_RATE } from '../audio/clip-audio';
import { StereoChunk } from '../audio/stereo-buffer';
import { EncodedPacket } from '../media/media-types';
import { AudioPacket, WebmMuxerOptions } from '../media/webm-muxer';
import { encoderFailure } from './encoder';

/** 20 ms, what encoders make unless told otherwise. */
const PACKET_FRAMES = 960;
const PACKET_DURATION = 20_000;

export type OpusTrackOptions = NonNullable<WebmMuxerOptions['audio']>;

export const OPUS_CONFIG: AudioEncoderConfig = {
  codec: 'opus',
  sampleRate: OUTPUT_SAMPLE_RATE,
  numberOfChannels: 2,
  bitrate: 160_000,
};

/** The file's header needs the encoder's settings, which come with its first packet. */
export async function audioTrackOptions(): Promise<OpusTrackOptions> {
  const silence = toAudioData(silentSound(PACKET_FRAMES), 0);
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

/**
 * WebKit does not give the last packet, so this much silence goes after the sound to push it out:
 * the end of the sound, up to one packet, and the codec delay.
 */
export function endPadding(): StereoChunk {
  return silentSound(2 * PACKET_FRAMES);
}

/**
 * Gives the packets the times they need in the file, and null for those after the end of the sound.
 * Browsers differ: Firefox starts before zero by the codec delay, and in WebKit the times depend on
 * how the sound was cut into pieces. The packets themselves follow each other without gaps. The last
 * one is shortened to end with the sound, so that the sound does not outlast the picture.
 */
export function packetClock(
  frames: number,
  { codecDelay }: Pick<OpusTrackOptions, 'codecDelay'>,
): (packet: EncodedPacket) => AudioPacket | null {
  const delayFrames = Math.round((codecDelay * OUTPUT_SAMPLE_RATE) / 1e6);
  const needed = Math.ceil((frames + delayFrames) / PACKET_FRAMES);
  const extraFrames = needed * PACKET_FRAMES - delayFrames - frames;
  const padding = Math.round((extraFrames * 1e6) / OUTPUT_SAMPLE_RATE);
  let count = 0;
  return (packet) => {
    if (count >= needed) return null;
    const timestamp = count++ * PACKET_DURATION;
    if (count < needed || padding === 0) {
      return { ...packet, timestamp, duration: PACKET_DURATION };
    }
    return { ...packet, timestamp, duration: PACKET_DURATION - padding, discardPadding: padding };
  };
}

function silentSound(frames: number): StereoChunk {
  return [new Float32Array(frames), new Float32Array(frames)];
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
