import { projectDuration } from '../model/timeline';
import { frameCount, schedule, sourceTimeOf } from './schedule';
import { projectOf } from './test-projects';

/** Lengths and speeds that have no exact binary form. */
const awkward = projectOf(
  Array.from({ length: 300 }, (_, i) => ({
    in: i * 0.3,
    out: i * 0.3 + 0.1 + (i % 7) * 0.13,
    speed: [0.7, 1.1, 0.3, 2][i % 4],
  })),
);

describe('schedule', () => {
  it.each([30, 60, 48_000])('never moves a clip by more than half a unit at %i/s', (rate) => {
    const slots = schedule(awkward, rate);
    expect(slots[0].from).toBe(0);
    for (const [i, { start, from, to }] of slots.entries()) {
      expect(Math.abs(from - start * rate)).toBeLessThanOrEqual(0.5);
      expect(to).toBeGreaterThan(from);
      if (i > 0) expect(from).toBe(slots[i - 1].to);
    }
    expect(slots.at(-1)?.to).toBe(Math.round(projectDuration(awkward) * rate));
  });

  it('counts the frames of the whole timeline', () => {
    // Four times 3.4 frames: rounding every clip would give 12.
    const clip = { in: 0, out: 3.4 / 30 };
    expect(frameCount(projectOf([clip, clip, clip, clip]))).toBe(14);
  });

  it('keeps source times inside the clip and in step with the timeline', () => {
    for (const slot of schedule(awkward, 30)) {
      for (let n = slot.from; n < slot.to; n++) {
        const time = sourceTimeOf(slot, n, 30);
        expect(time).toBeGreaterThanOrEqual(slot.clip.in);
        expect(time).toBeLessThan(slot.clip.out);
      }
    }
    const [slot] = schedule(projectOf([{ in: 10, out: 12, speed: 0.5 }]), 30);
    expect(sourceTimeOf(slot, 30, 30)).toBe(10.5);
  });
});
