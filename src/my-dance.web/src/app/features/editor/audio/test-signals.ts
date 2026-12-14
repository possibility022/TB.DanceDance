import { StereoChunk } from './stereo-buffer';

/** Helpers for the specs in this folder. */

export function sine(frequency: number, rate: number, frames: number, amplitude = 0.5) {
  return Float32Array.from(
    { length: frames },
    (_, i) => amplitude * Math.sin((2 * Math.PI * frequency * i) / rate),
  );
}

/** Something like music: a chord, a beat and some noise, different on each side. */
export function music(frames: number): StereoChunk {
  let seed = 1;
  const noise = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const t = i / 48000;
    const beat = Math.exp(-30 * (t % 0.5)) * Math.sin(2 * Math.PI * 70 * (t % 0.5));
    const chord = Math.sin(1382 * t) + Math.sin(1741 * t) + Math.sin(2073 * t);
    left[i] = 0.3 * beat + 0.08 * chord + 0.02 * noise();
    right[i] = 0.3 * beat + 0.1 * Math.sin(2073 * t) + 0.02 * noise();
  }
  return [left, right];
}

export function concat(chunks: Iterable<StereoChunk>): StereoChunk {
  const all = [...chunks];
  const length = all.reduce((sum, [left]) => sum + left.length, 0);
  const result: StereoChunk = [new Float32Array(length), new Float32Array(length)];
  let at = 0;
  for (const [left, right] of all) {
    result[0].set(left, at);
    result[1].set(right, at);
    at += left.length;
  }
  return result;
}

interface Processor {
  push(chunk: StereoChunk): StereoChunk;
  flush(): StereoChunk | Iterable<StereoChunk>;
}

/** Feeds the input in pieces of the given sizes, repeating the list. */
export function run(processor: Processor, input: StereoChunk, sizes = [960]): StereoChunk {
  const output: StereoChunk[] = [];
  for (let at = 0, n = 0; at < input[0].length; n++) {
    const end = at + sizes[n % sizes.length];
    output.push(processor.push([input[0].subarray(at, end), input[1].subarray(at, end)]));
    at = end;
  }
  const rest = processor.flush();
  output.push(...(Array.isArray(rest) ? [rest as StereoChunk] : (rest as Iterable<StereoChunk>)));
  return concat(output);
}

/** Strength of one frequency, 1 for a sine of amplitude 1. */
export function goertzel(samples: Float32Array, frequency: number, rate = 48000): number {
  let re = 0;
  let im = 0;
  let weight = 0;
  for (let i = 0; i < samples.length; i++) {
    const window = Math.sin((Math.PI * (i + 0.5)) / samples.length) ** 2;
    const angle = (2 * Math.PI * frequency * i) / rate;
    re += window * samples[i] * Math.cos(angle);
    im += window * samples[i] * Math.sin(angle);
    weight += window;
  }
  return (2 * Math.hypot(re, im)) / weight;
}

export function zeroCrossingFrequency(samples: Float32Array, rate = 48000): number {
  let first = -1;
  let last = -1;
  let periods = -1;
  for (let i = 1; i < samples.length; i++) {
    if (samples[i - 1] < 0 && samples[i] >= 0) {
      last = i - samples[i] / (samples[i] - samples[i - 1]);
      if (first < 0) first = last;
      periods++;
    }
  }
  return (periods * rate) / (last - first);
}

export function largestDifference(a: Float32Array, b: Float32Array): number {
  let largest = 0;
  for (let i = 0; i < a.length; i++) largest = Math.max(largest, Math.abs(a[i] - b[i]));
  return largest;
}
