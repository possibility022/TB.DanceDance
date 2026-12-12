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

  it('shortens the last packet to the end of the sound', () => {
    const clock = packetClock(48_000, { codecDelay: CODEC_DELAY });
    const packets = Array.from({ length: 60 }, () => clock(packetAt(0))).filter((p) => p !== null);
    // 48 000 + 312 frames need 51 packets; 648 frames of the last one are padding.
    expect(packets).toHaveLength(51);
    expect(packets.at(-2)).toMatchObject({ duration: 20_000 });
    expect(packets.at(-2)?.discardPadding).toBeUndefined();
    expect(packets.at(-1)).toMatchObject({
      timestamp: 1_000_000,
      duration: 6500,
      discardPadding: 13_500,
    });
    const end = packets.at(-1)!.timestamp + packets.at(-1)!.duration! - CODEC_DELAY;
    expect(end).toBe(1_000_000);
  });

  it('adds no padding when the sound fills the last packet', () => {
    const clock = packetClock(960 - 312, { codecDelay: CODEC_DELAY });
    expect(clock(packetAt(0))).toEqual({ ...packetAt(0), timestamp: 0, duration: 20_000 });
  });
});
