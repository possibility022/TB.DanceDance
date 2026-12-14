import { StereoBuffer, StereoChunk } from './stereo-buffer';

/** Zero crossings of the sinc on each side. 16 keeps music flat up to about 18 kHz at 44.1 kHz. */
const HALF_WIDTH = 16;
/** Kaiser window shape: about 80 dB of stop-band attenuation. */
const KAISER_BETA = 8;

/** Streaming windowed-sinc sample rate converter. Output frame n is the input at n * in / out. */
export class Resampler {
  private readonly step: number;
  private readonly phases: number;
  private readonly halfTaps: number;
  private readonly kernel: Float32Array;
  private readonly input = new StereoBuffer();
  private inputFrames = 0;
  private outputFrames = 0;

  constructor(
    private readonly inputRate: number,
    private readonly outputRate: number,
  ) {
    // in/out as a reduced fraction: positions stay exact integers, so there is no drift.
    const divisor = gcd(inputRate, outputRate);
    this.step = inputRate / divisor;
    this.phases = outputRate / divisor;
    // Going down in rate, the filter must also remove what the output cannot hold.
    const cutoff = Math.min(1, outputRate / inputRate);
    this.halfTaps = Math.ceil(HALF_WIDTH / cutoff);
    this.kernel =
      inputRate === outputRate
        ? new Float32Array(0)
        : createKernel(this.phases, this.halfTaps, cutoff);
    this.input.appendSilence(this.halfTaps);
  }

  /** With equal rates the given arrays are returned as they are. */
  push(chunk: StereoChunk): StereoChunk {
    this.inputFrames += chunk[0].length;
    if (this.inputRate === this.outputRate) return chunk;

    this.input.append(chunk);
    // Output n reads up to floor(n * step / phases) + halfTaps, which must have arrived.
    const lastReady = this.inputFrames - this.halfTaps - 1;
    return this.produce(Math.floor(((lastReady + 1) * this.phases - 1) / this.step) + 1);
  }

  /** After this the total output is exactly round(input frames * out / in). */
  flush(): StereoChunk {
    if (this.inputRate === this.outputRate) return [new Float32Array(0), new Float32Array(0)];
    this.input.appendSilence(this.halfTaps + 1);
    return this.produce(Math.round((this.inputFrames * this.outputRate) / this.inputRate));
  }

  private produce(until: number): StereoChunk {
    const count = Math.max(0, until - this.outputFrames);
    const outLeft = new Float32Array(count);
    const outRight = new Float32Array(count);
    const { left, right, origin } = this.input;
    const { kernel, phases, step } = this;
    const taps = 2 * this.halfTaps;

    let position = Math.floor((this.outputFrames * step) / phases);
    let phase = (this.outputFrames * step) % phases;
    for (let n = 0; n < count; n++) {
      // The buffer starts with halfTaps of silence, so input frame p is at buffer frame
      // p + halfTaps, and the first tap (p - halfTaps + 1) is at p + 1.
      const from = position + 1 - origin;
      const row = phase * taps;
      let sumLeft = 0;
      let sumRight = 0;
      for (let i = 0; i < taps; i++) {
        const weight = kernel[row + i];
        sumLeft += weight * left[from + i];
        sumRight += weight * right[from + i];
      }
      outLeft[n] = sumLeft;
      outRight[n] = sumRight;

      phase += step;
      position += Math.floor(phase / phases);
      phase %= phases;
    }

    this.outputFrames += count;
    this.input.discardBefore(position + 1);
    return [outLeft, outRight];
  }
}

const CENTER_GAIN = Math.SQRT1_2;

/**
 * Mono is copied to both sides. More channels are mixed down in the Web Audio order
 * (L R C LFE SL SR; 4 channels are L R SL SR), without the LFE and scaled so it cannot clip.
 */
export function toStereo(channels: readonly Float32Array[]): StereoChunk {
  const [left, right] = channels;
  if (channels.length === 1) return [left, left];
  if (channels.length === 2) return [left, right];

  const center = channels.length === 4 ? -1 : 2;
  const firstSurround = channels.length === 4 ? 2 : channels.length === 5 ? 3 : 4;
  const sides: [number, number][][] = [[[0, 1]], [[1, 1]]];
  for (const side of sides) if (center >= 0) side.push([center, CENTER_GAIN]);
  for (let c = firstSurround; c < channels.length; c++) {
    sides[(c - firstSurround) % 2].push([c, CENTER_GAIN]);
  }
  const loudest = Math.max(...sides.map((side) => side.reduce((sum, [, gain]) => sum + gain, 0)));

  return sides.map((side) => {
    const mixed = new Float32Array(left.length);
    for (const [channel, gain] of side) {
      const samples = channels[channel];
      for (let i = 0; i < mixed.length; i++) mixed[i] += (samples[i] * gain) / loudest;
    }
    return mixed;
  }) as StereoChunk;
}

/** One row of weights for every possible fraction between two input frames. */
function createKernel(phases: number, halfTaps: number, cutoff: number): Float32Array {
  const taps = 2 * halfTaps;
  const kernel = new Float32Array(phases * taps);
  const row = new Float64Array(taps);
  for (let phase = 0; phase < phases; phase++) {
    let sum = 0;
    for (let i = 0; i < taps; i++) {
      const distance = i - halfTaps + 1 - phase / phases;
      const x = Math.PI * cutoff * distance;
      const sinc = x === 0 ? 1 : Math.sin(x) / x;
      const edge = distance / halfTaps;
      row[i] = sinc * besselI0(KAISER_BETA * Math.sqrt(Math.max(0, 1 - edge * edge)));
      sum += row[i];
    }
    // The same total weight in every row, otherwise the level ripples at the beat of the rates.
    for (let i = 0; i < taps; i++) kernel[phase * taps + i] = row[i] / sum;
  }
  return kernel;
}

function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; term > sum * 1e-10; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}
