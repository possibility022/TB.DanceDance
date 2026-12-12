import { ClipAudioRenderer, OUTPUT_SAMPLE_RATE } from '../audio/clip-audio';
import { StereoChunk } from '../audio/stereo-buffer';
import { EncodedPacket, MediaDemuxer, MediaError } from '../media/media-types';
import { Clip } from '../model/project';
import { decoderError } from './video-frames';
import { Wake } from './wake';

/** Microseconds. A decoder that has just started needs a few packets before its sound is right. */
const RUN_UP = 100_000;
const MAX_QUEUED_PACKETS = 16;
/** Microseconds. Smaller differences are rounding. */
const MAX_PACKET_DRIFT = 40_000;
/** Microseconds. For packets without a duration; the longest Vorbis packet is shorter. */
const MAX_PACKET_STEP = 150_000;

/**
 * Where decoded sound goes when `position` samples are already there and it belongs at `start`: the silence to
 * put before it, and how many of its samples to leave out.
 */
export function placeSound(position: number, start: number, length: number, sampleRate: number) {
  // Within a clip 10 ms is rounding, and correcting it would click.
  const tolerance = position === 0 ? 0 : sampleRate / 100;
  const gap = start - position;
  return {
    silence: gap > tolerance ? gap : 0,
    skip: gap < -tolerance ? Math.min(length, -gap) : 0,
  };
}

/** The sound of one clip, exactly `outputFrames` long. Without a demuxer, or sound in it, that is silence. */
export async function* clipSound(
  demuxer: MediaDemuxer | null,
  clip: Clip,
  outputFrames: number,
  signal: AbortSignal,
): AsyncGenerator<StereoChunk> {
  const start = clip.in * 1e6;
  const options = { speed: clip.speed, gain: clip.volume, outputFrames };
  let renderer: ClipAudioRenderer | null = null;
  let position = 0;

  if (demuxer?.audio) {
    // Decided by the first sound, because decoders know this better than the file does.
    let sampleRate = 0;
    let channelCount = 0;
    const from = start - RUN_UP;
    const to = clip.out * 1e6 + RUN_UP;
    for await (const { data, timestamp } of decodeSound(demuxer, from, to, signal)) {
      const { numberOfFrames } = data;
      sampleRate ||= data.sampleRate;
      channelCount ||= data.numberOfChannels;
      const isSameRate = data.sampleRate === sampleRate;
      let channels: Float32Array[];
      try {
        channels = copyChannels(data, channelCount);
      } finally {
        data.close();
      }
      if (!isSameRate) {
        throw new MediaError('unsupported', 'The sound of the recording changes its sample rate');
      }
      renderer ??= new ClipAudioRenderer({
        ...options,
        inputSampleRate: sampleRate,
        inputChannels: channelCount,
      });

      const at = Math.round(((timestamp - start) * sampleRate) / 1e6);
      const { silence, skip } = placeSound(position, at, numberOfFrames, sampleRate);
      // In blocks, because a hole may be long.
      for (let left = silence; left > 0; left -= sampleRate) {
        const empty = new Float32Array(Math.min(left, sampleRate));
        yield renderer.push(channels.map(() => empty));
      }
      yield renderer.push(channels.map((samples) => samples.subarray(skip)));
      position += silence + numberOfFrames - skip;
    }
  }

  renderer ??= new ClipAudioRenderer({
    ...options,
    gain: 0,
    inputSampleRate: OUTPUT_SAMPLE_RATE,
    inputChannels: 2,
  });
  yield* renderer.flush();
}

interface DecodedSound {
  readonly data: AudioData;
  /** Microseconds in the source. Use this one: the decoder may have been given shifted times. */
  readonly timestamp: number;
}

/** The receiver closes the data. */
async function* decodeSound(
  demuxer: MediaDemuxer,
  from: number,
  to: number,
  signal: AbortSignal,
): AsyncGenerator<DecodedSound> {
  if (!demuxer.audio) return;
  const decoded: AudioData[] = [];
  const wake = new Wake();
  let failure: unknown = null;
  const decoder = new AudioDecoder({
    output: (data) => {
      // Firefox answers the first Vorbis packet with nothing, at a meaningless time.
      if (data.numberOfFrames > 0) decoded.push(data);
      else data.close();
    },
    error: (error) => {
      failure = error;
      wake.notify();
    },
  });
  decoder.addEventListener('dequeue', wake.notify);

  const flush = async () => {
    try {
      await decoder.flush();
    } catch (error) {
      throw decoderError(failure ?? error);
    }
  };
  // WebKit returns sound backwards and at wrong times when the first packet is before zero, as it is
  // at the start of most files. So the decoder gets times that start at zero then.
  let shift: number | null = null;
  function* ready() {
    for (let data = decoded.shift(); data; data = decoded.shift()) {
      yield { data, timestamp: data.timestamp - (shift ?? 0) };
    }
  }

  try {
    decoder.configure(demuxer.audio.decoderConfig);
    const isContinuous = continuityCheck();
    for await (const packet of demuxer.packets('audio', from, to, signal)) {
      // Decoders count time from the first packet, so after a hole they must start again.
      if (!isContinuous(packet)) await flush();
      await wake.until(() => failure !== null || decoder.decodeQueueSize < MAX_QUEUED_PACKETS);
      if (failure !== null) throw decoderError(failure);
      const { data, duration } = packet;
      shift ??= Math.max(0, -packet.timestamp);
      const timestamp = packet.timestamp + shift;
      const init = { type: 'key', timestamp, data, duration: duration ?? undefined };
      decoder.decode(new EncodedAudioChunk(init as EncodedAudioChunkInit));
      yield* ready();
    }
    await flush();
    yield* ready();
  } finally {
    if (decoder.state !== 'closed') decoder.close();
    for (const data of decoded) data.close();
  }
}

function continuityCheck(): (packet: EncodedPacket) => boolean {
  let previous: number | null = null;
  let expected: number | null = null;
  return ({ timestamp, duration }) => {
    const isContinuous =
      previous === null ||
      (expected === null
        ? timestamp - previous < MAX_PACKET_STEP
        : Math.abs(timestamp - expected) < MAX_PACKET_DRIFT);
    previous = timestamp;
    const base = isContinuous ? (expected ?? timestamp) : timestamp;
    expected = duration === null ? null : base + duration;
    return isContinuous;
  };
}

/** Always `count` channels: when the sound has fewer for a while, the last one is repeated. */
function copyChannels(data: AudioData, count: number): Float32Array[] {
  return Array.from({ length: count }, (_, channel) => {
    const samples = new Float32Array(data.numberOfFrames);
    const planeIndex = Math.min(channel, data.numberOfChannels - 1);
    data.copyTo(samples, { planeIndex, format: 'f32-planar' });
    return samples;
  });
}
