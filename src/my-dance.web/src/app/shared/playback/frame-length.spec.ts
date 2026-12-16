import { frameSecondsBetween, frameStep } from './frame-length';

describe('frameSecondsBetween', () => {
  const report = (mediaTime: number, presentedFrames: number) => ({ mediaTime, presentedFrames });

  it('snaps to a common frame rate', () => {
    expect(frameSecondsBetween(report(1, 10), report(1.0401, 11))).toBe(1 / 25);
    expect(frameSecondsBetween(report(1, 10), report(1 + 1 / 30, 11))).toBe(1 / 30);
    expect(frameSecondsBetween(report(1, 10), report(1.0167, 11))).toBe(1 / 60);
  });

  it('keeps an unusual frame length as it is', () => {
    expect(frameSecondsBetween(report(1, 10), report(1.0625, 11))).toBeCloseTo(0.0625);
  });

  it('does not tell from reports that are not neighbours', () => {
    expect(frameSecondsBetween(report(1, 10), report(1.08, 12))).toBeNull();
    expect(frameSecondsBetween(report(1, 10), report(1.04, 10))).toBeNull();
  });

  it('does not tell after a seek', () => {
    expect(frameSecondsBetween(report(1, 10), report(9, 11))).toBeNull();
    expect(frameSecondsBetween(report(9, 10), report(1, 11))).toBeNull();
  });
});

describe('frameStep', () => {
  const frame = 1 / 25;

  it('goes to the middle of the next frame', () => {
    expect(frameStep(0, 1, frame, 10)).toBeCloseTo(1.5 * frame);
    expect(frameStep(1.5 * frame, 1, frame, 10)).toBeCloseTo(2.5 * frame);
  });

  it('goes back', () => {
    expect(frameStep(2.5 * frame, -1, frame, 10)).toBeCloseTo(1.5 * frame);
  });

  it('counts a time on the edge of a frame as that frame', () => {
    expect(frameStep(2 * frame, 1, frame, 10)).toBeCloseTo(3.5 * frame);
  });

  it('stays inside the recording', () => {
    expect(frameStep(0, -1, frame, 10)).toBe(0);
    expect(frameStep(10, 1, frame, 10)).toBe(10);
  });

  it('starts from 0 when the time is not a number', () => {
    expect(frameStep(NaN, 1, frame, 10)).toBeCloseTo(1.5 * frame);
  });
});
