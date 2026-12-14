import { ClipAudioOptions, ClipAudioRenderer } from './clip-audio';
import { StereoChunk } from './stereo-buffer';
import { concat, goertzel, music, sine } from './test-signals';

const defaults: ClipAudioOptions = {
  inputSampleRate: 48000,
  inputChannels: 2,
  speed: 1,
  gain: 1,
  outputFrames: 48000,
};

function render(options: Partial<ClipAudioOptions>, input: readonly Float32Array[], size = 960) {
  const renderer = new ClipAudioRenderer({ ...defaults, ...options });
  const output: StereoChunk[] = [];
  for (let at = 0; at < input[0].length; at += size) {
    output.push(renderer.push(input.map((channel) => channel.subarray(at, at + size))));
  }
  output.push(...renderer.flush());
  return concat(output);
}

describe('ClipAudioRenderer', () => {
  it.each([0, 1, 100, 47999, 48000, 48001, 200000])('gives exactly %i frames', (outputFrames) => {
    for (const speed of [0.25, 1, 2]) {
      const [left, right] = render({ outputFrames, speed }, music(48000));
      expect(left.length).toBe(outputFrames);
      expect(right.length).toBe(outputFrames);
      expect(left.every(Number.isFinite)).toBe(true);
    }
  });

  it('converts rate, channels and speed together without changing the pitch', () => {
    const input = sine(440, 44100, 44100);
    const [left, right] = render(
      { inputSampleRate: 44100, inputChannels: 1, speed: 0.5, outputFrames: 96000 },
      [input],
      1024,
    );
    expect(goertzel(left.subarray(4800, -4800), 440)).toBeCloseTo(0.5, 1);
    expect(right).toEqual(left);
  });

  it('fades at both ends and only there', () => {
    const ones = new Float32Array(48000).fill(1);
    const [left] = render({ gain: 0.5 }, [ones, ones]);
    expect(left[0]).toBeLessThan(0.01);
    expect(left[120]).toBeCloseTo(0.25, 2);
    expect(left.subarray(240, -240).every((sample) => sample === 0.5)).toBe(true);
    expect(left[48000 - 120]).toBeCloseTo(0.25, 2);
    expect(left[47999]).toBeLessThan(0.01);
  });

  it('fades out before the silence when the sound ends early', () => {
    const ones = new Float32Array(10000).fill(1);
    const [left] = render({}, [ones, ones]);
    expect(left[9000]).toBe(1);
    expect(left[9999]).toBeLessThan(0.01);
    expect(left.subarray(10000).every((sample) => sample === 0)).toBe(true);
  });

  it('is silent when the gain is 0, without any input', () => {
    const [left] = concat(new ClipAudioRenderer({ ...defaults, gain: 0 }).flush());
    expect(left.length).toBe(48000);
    expect(left.every((sample) => sample === 0)).toBe(true);
  });

  it('does not change the input and does not depend on the chunk size', () => {
    const input = music(48000);
    const copy = input.map((channel) => channel.slice());
    const options = { inputSampleRate: 44100, speed: 0.75, gain: 0.8, outputFrames: 69000 };
    expect(render(options, input, 333)).toEqual(render(options, input, 48000));
    expect(input).toEqual(copy);
  });

  it('rejects a change in the number of channels', () => {
    const renderer = new ClipAudioRenderer(defaults);
    expect(() => renderer.push([new Float32Array(10)])).toThrow(/2 audio channels/);
  });
});
