import { packetClock } from './opus';

const CODEC_DELAY = 6500;
const packetAt = (timestamp: number) => ({
  data: new Uint8Array(1),
  timestamp,
  duration: null,
  isKey: true,
});

describe('packetClock', () => {
  const timesOf = (frames: number, given: readonly number[]) => {
    const clock = packetClock(frames, { codecDelay: CODEC_DELAY });
    return given.map((time) => clock(packetAt(time))?.timestamp ?? null);
  };

  it('counts from zero, whatever times the browser gives', () => {
    const expected = [0, 20_000, 40_000];
    expect(timesOf(48_000, [0, 20_000, 40_000])).toEqual(expected);
    expect(timesOf(48_000, [-6500, 13_500, 33_500])).toEqual(expected);
    expect(timesOf(48_000, [0, 22_083, 38_333])).toEqual(expected);
  });

  it('ends with the packet that holds the last of the sound', () => {
    const count = (frames: number) =>
      timesOf(frames, new Array<number>(20).fill(0)).filter((time) => time !== null).length;
    // The delay of 312 frames has to fit too.
    expect(count(960 - 312)).toBe(1);
    expect(count(960)).toBe(2);
    expect(count(9600)).toBe(11);
    expect(count(1920 - 312 + 1)).toBe(3);
  });
});
