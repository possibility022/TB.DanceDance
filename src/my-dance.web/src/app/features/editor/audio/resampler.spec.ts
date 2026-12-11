import { Resampler, toStereo } from './resampler';
import { goertzel, largestDifference, music, run, sine } from './test-signals';

describe('Resampler', () => {
  it.each([
    [44100, 48000, 44100],
    [44100, 48000, 12345],
    [48000, 44100, 10001],
    [8000, 48000, 777],
    [96000, 48000, 9999],
    [22050, 48000, 1],
    [44100, 48000, 0],
  ])('%i -> %i gives the exact length for %i frames', (from, to, frames) => {
    const input = new Float32Array(frames);
    const [left, right] = run(new Resampler(from, to), [input, input], [100]);
    expect(left.length).toBe(Math.round((frames * to) / from));
    expect(right.length).toBe(left.length);
  });

  it.each([100, 1000, 10000, 18000])('reproduces a %i Hz sine from 44.1 kHz', (frequency) => {
    const input = sine(frequency, 44100, 44100);
    const [left] = run(new Resampler(44100, 48000), [input, input], [441, 1, 1000]);
    const expected = sine(frequency, 48000, 48000);
    const edge = 100;
    const error = largestDifference(
      left.subarray(edge, -edge),
      expected.subarray(edge, expected.length - edge),
    );
    expect(error).toBeLessThan(0.0005);
  });

  it('removes what the output rate cannot hold', () => {
    const input = sine(30000, 96000, 96000);
    const [left] = run(new Resampler(96000, 48000), [input, input]);
    expect(Math.max(...left.subarray(100, -100).map(Math.abs))).toBeLessThan(0.001);
    expect(goertzel(left, 18000)).toBeLessThan(0.0005);
  });

  it('does not depend on the chunk size', () => {
    const input = music(20000);
    const whole = run(new Resampler(44100, 48000), input, [20000]);
    const pieces = run(new Resampler(44100, 48000), input, [1, 7, 1024, 333]);
    expect(pieces).toEqual(whole);
  });

  it('passes equal rates through untouched', () => {
    const input = music(1000);
    expect(new Resampler(48000, 48000).push(input)).toBe(input);
  });
});

describe('toStereo', () => {
  const constant = (value: number) => new Float32Array(4).fill(value);

  it('copies mono to both sides', () => {
    const mono = constant(0.5);
    expect(toStereo([mono])).toEqual([mono, mono]);
  });

  it('mixes 5.1 with the surrounds on their own side and without the LFE', () => {
    const [left, right] = toStereo([1, 0, 0, 1, 0, 0].map(constant));
    expect(left[0]).toBeCloseTo(1 / (1 + Math.SQRT2), 5);
    expect(right[0]).toBe(0);
    const [, surroundRight] = toStereo([0, 0, 0, 0, 0, 1].map(constant));
    expect(surroundRight[0]).toBeCloseTo(Math.SQRT1_2 / (1 + Math.SQRT2), 5);
  });

  it.each([3, 4, 5, 6, 8])('does not clip with %i full-scale channels', (count) => {
    const [left, right] = toStereo(Array.from({ length: count }, () => constant(1)));
    expect(left[0]).toBeGreaterThan(0.6);
    expect(Math.max(left[0], right[0])).toBeLessThanOrEqual(1.000001);
  });
});
