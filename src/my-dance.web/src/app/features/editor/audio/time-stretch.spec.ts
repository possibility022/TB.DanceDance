import { StereoChunk } from './stereo-buffer';
import { goertzel, music, run, sine, zeroCrossingFrequency } from './test-signals';
import { TimeStretcher } from './time-stretch';

const SPEEDS = [0.25, 0.5, 0.75, 0.9, 1.5, 2];

describe('TimeStretcher', () => {
  it.each(SPEEDS)('keeps the pitch at speed %f', (speed) => {
    for (const frequency of [55, 82, 440, 3000, 9000]) {
      const input = sine(frequency, 48000, 96000);
      const [left] = run(new TimeStretcher(speed), [input, input]);
      const middle = left.subarray(4800, -4800);
      expect(Math.abs(zeroCrossingFrequency(middle) / frequency - 1)).toBeLessThan(0.005);
      // Still one clean tone of the same strength everywhere, not a warbling one.
      for (let at = 0; at + 12000 <= middle.length; at += 12000) {
        expect(goertzel(middle.subarray(at, at + 12000), frequency)).toBeGreaterThan(0.47);
      }
    }
  });

  it.each(SPEEDS)('keeps clicks in their place at speed %f', (speed) => {
    const interval = 24000;
    const clicks = 40;
    const input = new Float32Array(interval * clicks);
    for (let c = 0; c < clicks; c++) {
      for (let i = 0; i < 48; i++) input[c * interval + 12000 + i] = Math.sin(i / 2) * 0.8;
    }
    const [left] = run(new TimeStretcher(speed), [input, input]);

    for (let c = 0; c < clicks; c++) {
      const from = Math.round((c * interval) / speed);
      const to = Math.round(((c + 1) * interval) / speed);
      let energy = 0;
      let moment = 0;
      for (let i = from; i < to; i++) {
        energy += left[i] ** 2;
        moment += left[i] ** 2 * i;
      }
      const sourceTime = (moment / energy) * speed;
      const error = Math.abs(sourceTime - (c * interval + 12024)) / 48;
      expect(error).toBeLessThan(15);
    }
  });

  it('has no drift after two minutes', () => {
    // A slowly rising level tells which source time is heard: 0 at the start, 1 at the end.
    const frames = 48000 * 120;
    const speed = 0.7;
    const stretcher = new TimeStretcher(speed);
    let produced = 0;
    let worst = 0;
    const check = ([left]: StereoChunk) => {
      for (let i = 0; i < left.length; i += 997) {
        worst = Math.max(worst, Math.abs(left[i] * 120 - ((produced + i) * speed) / 48000));
      }
      produced += left.length;
    };
    for (let at = 0; at < frames; at += 48000) {
      const ramp = Float32Array.from({ length: 48000 }, (_, i) => (at + i) / frames);
      check(stretcher.push([ramp, ramp]));
    }
    check(stretcher.flush());
    expect(produced).toBe(Math.round(frames / speed));
    expect(worst).toBeLessThan(0.015);
  });

  it.each([0, 1, 100, 640, 1000, 4800, 50001])('gives the exact length for %i frames', (frames) => {
    for (const speed of [...SPEEDS, 1, 1.37]) {
      const [left, right] = run(new TimeStretcher(speed), music(frames), [333]);
      expect(left.length).toBe(Math.round(frames / speed));
      expect(right.length).toBe(left.length);
      expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
    }
  });

  it('does not depend on the chunk size', () => {
    const input = music(40000);
    for (const speed of [0.25, 0.8, 2]) {
      const whole = run(new TimeStretcher(speed), input, [40000]);
      expect(run(new TimeStretcher(speed), input, [1, 960, 13, 5000])).toEqual(whole);
    }
  });

  it('keeps the level from the first to the last moment', () => {
    const input = sine(440, 48000, 48000);
    for (const speed of SPEEDS) {
      const [left] = run(new TimeStretcher(speed), [input, input]);
      for (let at = 0; at + 480 <= left.length; at += 480) {
        const loudest = Math.max(...left.subarray(at, at + 480).map(Math.abs));
        expect(loudest).toBeGreaterThan(0.35);
        expect(loudest).toBeLessThan(0.51);
      }
    }
  });

  it('moves both channels together, also when one is inverted', () => {
    const left = sine(220, 48000, 48000);
    const right = left.map((sample) => -sample);
    const [outLeft, outRight] = run(new TimeStretcher(0.6), [left, right]);
    expect(goertzel(outLeft.subarray(4800, -4800), 220)).toBeGreaterThan(0.47);
    expect(outRight.every((sample, i) => sample === -outLeft[i])).toBe(true);
  });

  it('gives silence for silence', () => {
    const silence = new Float32Array(20000);
    const [left] = run(new TimeStretcher(0.5), [silence, silence]);
    expect(left.every((sample) => sample === 0)).toBe(true);
  });

  it('is a pass-through at speed 1', () => {
    const input = music(5000);
    expect(new TimeStretcher(1).push(input)).toBe(input);
    expect(run(new TimeStretcher(1), input, [77])).toEqual(input);
  });
});
