import { Clip } from '../model/project';
import { layout } from '../model/timeline';
import { continues, isPastClip, pickSlot, seekTarget, SlotUse, upcomingJumps } from './schedule';
import { testClip, testProject } from './test-video';

const entriesOf = (...clips: Clip[]) => layout(testProject(clips));

describe('seekTarget', () => {
  const clip = testClip('a', 1, 2);

  it('aims slightly inside the frame', () => {
    expect(seekTarget(clip, 1)).toBeCloseTo(1.001);
    expect(seekTarget(clip, 1.5)).toBeCloseTo(1.501);
  });

  it('shows the last frame of the clip at its end', () => {
    expect(seekTarget(clip, 2)).toBeCloseTo(1.999);
    expect(seekTarget(clip, 1.9995)).toBeCloseTo(1.999);
  });

  it('can look outside the clip while an edge is dragged', () => {
    expect(seekTarget(clip, 0)).toBeCloseTo(0.001);
    expect(seekTarget(clip, 3)).toBeCloseTo(2.999);
  });
});

it('a clip is over when the next frame would be the one at its end', () => {
  expect(isPastClip(testClip('a', 1, 2), 1.998)).toBe(false);
  expect(isPastClip(testClip('a', 1, 2), 1.9995)).toBe(true);
});

it('only the same source at the same place runs on', () => {
  const clip = testClip('a', 1, 2);
  expect(continues(clip, testClip('a', 2, 3))).toBe(true);
  expect(continues(clip, testClip('a', 1, 2))).toBe(false);
  expect(continues(clip, testClip('b', 2, 3))).toBe(false);
});

describe('upcomingJumps', () => {
  const a = testClip('a', 0, 4);
  const a2 = testClip('a', 4, 8);
  const b = testClip('b', 0, 4);
  const c = testClip('c', 0, 4);
  const d = testClip('d', 0, 4);

  it('skips clips that playback runs into, and takes two at most', () => {
    expect(upcomingJumps(entriesOf(a, a2, b, c, d), 0, 3.9)).toEqual([b, c]);
  });

  it('leaves out what is far away', () => {
    expect(upcomingJumps(entriesOf(a, b, c, d), 0, 0)).toEqual([b, c]);
    expect(upcomingJumps(entriesOf(testClip('a', 0, 60), b), 0, 10)).toEqual([]);
    expect(upcomingJumps(entriesOf(testClip('a', 0, 60), b), 0, 55)).toEqual([b]);
  });
});

describe('pickSlot', () => {
  const slot = (sourceId: string | null, target = 0, lastUsed = 0): SlotUse => ({
    sourceId,
    target,
    lastUsed,
  });

  it('prefers the one that is there, then the same source, then an empty one, then the oldest', () => {
    const there = slot('a', 5);
    const same = slot('a', 1);
    const empty = slot(null);
    const old = slot('b', 0, 1);
    const recent = slot('c', 0, 2);
    expect(pickSlot([recent, old, empty, same, there], 'a', 5)).toBe(there);
    expect(pickSlot([recent, old, empty, same], 'a', 5)).toBe(same);
    expect(pickSlot([recent, old, empty], 'a', 5)).toBe(empty);
    expect(pickSlot([recent, old], 'a', 5)).toBe(old);
    expect(pickSlot([], 'a', 5)).toBeUndefined();
  });

  it('keeps using the same video while scrubbing', () => {
    const shown = slot('a', 1, 9);
    expect(pickSlot([slot('a', 7), shown], 'a', 5, shown)).toBe(shown);
  });
});
