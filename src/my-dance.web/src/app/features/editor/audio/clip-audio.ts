import { Resampler, toStereo } from './resampler';
import { StereoChunk } from './stereo-buffer';
import { TimeStretcher } from './time-stretch';

export const OUTPUT_SAMPLE_RATE = 48_000;

/** 5 ms, enough to hide the jump where two clips meet. */
const FADE_FRAMES = 240;
const SILENCE_BLOCK = 9600;

export interface ClipAudioOptions {
  /** Take both from the first decoded `AudioData`; containers can be wrong about them. */
  readonly inputSampleRate: number;
  readonly inputChannels: number;
  readonly speed: number;
  /** 0..1. With 0 (muted) the input is ignored, so it need not be decoded: just call `flush`. */
  readonly gain: number;
  /** Length of the clip in the result, in 48 kHz frames. */
  readonly outputFrames: number;
}

/**
 * Turns the decoded audio of one clip into exactly `outputFrames` frames of 48 kHz stereo.
 * The first pushed frame must be the one at the clip's `in` point.
 */
export class ClipAudioRenderer {
  private readonly resampler: Resampler;
  private readonly stretcher: TimeStretcher;
  /** Frames taken from the stretcher, then frames handed to the caller. */
  private received = 0;
  private emitted = 0;
  /** The newest frames, kept back because the fade-out goes on whatever turns out to be last. */
  private tail: StereoChunk = [new Float32Array(0), new Float32Array(0)];

  constructor(private readonly options: ClipAudioOptions) {
    this.resampler = new Resampler(options.inputSampleRate, OUTPUT_SAMPLE_RATE);
    this.stretcher = new TimeStretcher(options.speed);
  }

  /** Returns what is ready, possibly zero frames. The input arrays are not changed. */
  push(channels: readonly Float32Array[]): StereoChunk {
    const { gain, inputChannels, outputFrames } = this.options;
    if (channels.length !== inputChannels) {
      throw new Error(`Expected ${inputChannels} audio channels, got ${channels.length}.`);
    }
    if (gain === 0 || this.received >= outputFrames) return empty();
    return this.accept(this.stretcher.push(this.resampler.push(toStereo(channels))));
  }

  /** Iterate to the end to get the rest. It comes in blocks, as missing sound may be long. */
  *flush(): Generator<StereoChunk, void, undefined> {
    const { gain, outputFrames } = this.options;
    if (gain > 0) {
      yield this.accept(this.stretcher.push(this.resampler.flush()));
      yield this.accept(this.stretcher.flush());
      const [left, right] = this.tail;
      for (let i = 0; i < left.length; i++) {
        const fade = Math.min(1, (left.length - i - 0.5) / FADE_FRAMES);
        left[i] *= fade;
        right[i] *= fade;
      }
      this.tail = empty();
      this.emitted += left.length;
      yield [left, right];
    }
    while (this.emitted < outputFrames) {
      const frames = Math.min(SILENCE_BLOCK, outputFrames - this.emitted);
      this.emitted += frames;
      yield [new Float32Array(frames), new Float32Array(frames)];
    }
  }

  private accept(chunk: StereoChunk): StereoChunk {
    const { gain, outputFrames } = this.options;
    const frames = Math.min(chunk[0].length, outputFrames - this.received);
    const held = this.tail[0].length;
    const joined = chunk.map((samples, channel) => {
      const result = new Float32Array(held + frames);
      result.set(this.tail[channel]);
      for (let i = 0; i < frames; i++) {
        const fade = Math.min(1, (this.received + i + 0.5) / FADE_FRAMES);
        result[held + i] = samples[i] * gain * fade;
      }
      return result;
    });
    this.received += frames;

    const ready = Math.max(0, held + frames - FADE_FRAMES);
    this.tail = [joined[0].slice(ready), joined[1].slice(ready)];
    this.emitted += ready;
    return [joined[0].subarray(0, ready), joined[1].subarray(0, ready)];
  }
}

function empty(): StereoChunk {
  return [new Float32Array(0), new Float32Array(0)];
}
