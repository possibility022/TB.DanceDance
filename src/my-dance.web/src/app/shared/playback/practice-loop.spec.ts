import {
  LOOP_END_TOLERANCE,
  LOOP_PAUSE_CHOICES,
  LoopMedia,
  LoopRunner,
  LoopWait,
  MAX_LOOP_PAUSE_SECONDS,
  MIN_LOOP_SECONDS,
  clampPause,
  fitLoop,
  fullRange,
  isInLoop,
  isUsableDuration,
  moveLoop,
  setLoopEnd,
  setLoopStart,
  shouldRestart,
  dragLoopEdge,
  loopBetween,
  loopEdgeBounds,
  isLongEnough,
} from './practice-loop';

/** Behaves like a <video> as far as the loop can tell. */
class FakeMedia implements LoopMedia {
  currentTime = 0;
  paused = true;
  seeking = false;
  readonly play = vi.fn(() => {
    this.paused = false;
  });
  readonly pause = vi.fn(() => {
    this.paused = true;
  });
}

describe('isUsableDuration', () => {
  it.each([
    [NaN, false],
    [Infinity, false],
    [0, false],
    [0.05, false],
    [MIN_LOOP_SECONDS, true],
    [42, true],
  ])('%s is %s', (duration, expected) => {
    expect(isUsableDuration(duration)).toBe(expected);
  });
});

describe('fullRange', () => {
  it('covers the recording', () => {
    expect(fullRange(42)).toEqual({ start: 0, end: 42 });
  });

  it('is empty while the length is unknown', () => {
    expect(fullRange(NaN)).toEqual({ start: 0, end: 0 });
  });
});

describe('setLoopStart', () => {
  const range = { start: 2, end: 5 };

  it('moves the start', () => {
    expect(setLoopStart(range, 3, 10)).toEqual({ start: 3, end: 5 });
  });

  it('keeps the start inside the recording', () => {
    expect(setLoopStart(range, -4, 10)).toEqual({ start: 0, end: 5 });
  });

  it('moves the end to the end of the recording when the start passes it', () => {
    expect(setLoopStart(range, 6, 10)).toEqual({ start: 6, end: 10 });
    expect(setLoopStart(range, 5, 10)).toEqual({ start: 5, end: 10 });
  });

  it('leaves room for the shortest loop at the very end', () => {
    const { start, end } = setLoopStart(range, 10, 10);
    expect(start).toBeCloseTo(10 - MIN_LOOP_SECONDS);
    expect(end).toBe(10);
  });

  it('ignores a time that is not a number', () => {
    expect(setLoopStart(range, NaN, 10)).toEqual(range);
  });
});

describe('setLoopEnd', () => {
  const range = { start: 2, end: 5 };

  it('moves the end', () => {
    expect(setLoopEnd(range, 8, 10)).toEqual({ start: 2, end: 8 });
  });

  it('keeps the end inside the recording', () => {
    expect(setLoopEnd(range, 99, 10)).toEqual({ start: 2, end: 10 });
  });

  it('moves the start to 0 when the end passes it', () => {
    expect(setLoopEnd(range, 1, 10)).toEqual({ start: 0, end: 1 });
    expect(setLoopEnd(range, 2, 10)).toEqual({ start: 0, end: 2 });
  });

  it('leaves room for the shortest loop at the very start', () => {
    expect(setLoopEnd(range, 0, 10)).toEqual({ start: 0, end: MIN_LOOP_SECONDS });
  });
});

describe('moveLoop', () => {
  const range = { start: 2, end: 5 };

  it('slides the range both ways and keeps its length', () => {
    expect(moveLoop(range, 3, 20)).toEqual({ start: 5, end: 8 });
    const back = moveLoop({ start: 5, end: 8 }, -1.5, 20);
    expect(back.start).toBeCloseTo(3.5);
    expect(back.end - back.start).toBeCloseTo(3);
  });

  it('stops at the start of the recording', () => {
    expect(moveLoop(range, -10, 20)).toEqual({ start: 0, end: 3 });
  });

  it('stops at the end of the recording', () => {
    expect(moveLoop(range, 100, 20)).toEqual({ start: 17, end: 20 });
  });

  it('stays put for a move of 0', () => {
    expect(moveLoop(range, 0, 20)).toEqual(range);
  });

  it('keeps the whole recording where it is', () => {
    expect(moveLoop({ start: 0, end: 20 }, 4, 20)).toEqual({ start: 0, end: 20 });
    expect(moveLoop({ start: 0, end: 20 }, -4, 20)).toEqual({ start: 0, end: 20 });
  });

  it('works with a recording of an odd, short length', () => {
    const moved = moveLoop({ start: 0.5, end: 1.2 }, 5, 1.7);
    expect(moved.end).toBeCloseTo(1.7);
    expect(moved.end - moved.start).toBeCloseTo(0.7);
    expect(moveLoop(range, 1, 0.05)).toEqual({ start: 0, end: 0.05 });
  });

  it('gives an empty range while the length is unknown', () => {
    expect(moveLoop(range, 1, 0)).toEqual({ start: 0, end: 0 });
    expect(moveLoop(range, 1, NaN)).toEqual({ start: 0, end: 0 });
  });

  it('fits the range to the recording when the move is not a number', () => {
    expect(moveLoop(range, NaN, 20)).toEqual(range);
    expect(moveLoop({ start: 2, end: 50 }, NaN, 20)).toEqual({ start: 2, end: 20 });
    expect(moveLoop(range, Infinity, 20)).toEqual(range);
  });
});

describe('fitLoop', () => {
  it('leaves a range that fits alone', () => {
    expect(fitLoop({ start: 1, end: 4 }, 10)).toEqual({ start: 1, end: 4 });
  });

  it('cuts a range at the end of a shorter recording', () => {
    expect(fitLoop({ start: 1, end: 40 }, 10)).toEqual({ start: 1, end: 10 });
  });

  it('moves a range that starts after the end of the recording', () => {
    const { start, end } = fitLoop({ start: 20, end: 40 }, 10);
    expect(start).toBeCloseTo(10 - MIN_LOOP_SECONDS);
    expect(end).toBe(10);
  });

  it('makes a range that is too short long enough', () => {
    expect(fitLoop({ start: 3, end: 3 }, 10)).toEqual({ start: 3, end: 3 + MIN_LOOP_SECONDS });
  });

  it('turns numbers that are not numbers into the whole recording', () => {
    expect(fitLoop({ start: NaN, end: Infinity }, 10)).toEqual({ start: 0, end: 10 });
  });
});

describe('shouldRestart', () => {
  const range = { start: 2, end: 5 };

  it('is false inside the loop', () => {
    expect(shouldRestart(2, range)).toBe(false);
    expect(shouldRestart(4.9, range)).toBe(false);
  });

  it('is true just before the end, at the end and after it', () => {
    expect(shouldRestart(5 - LOOP_END_TOLERANCE, range)).toBe(true);
    expect(shouldRestart(5, range)).toBe(true);
    expect(shouldRestart(7, range)).toBe(true);
  });

  it('is false before the start, so a run-up plays into the loop', () => {
    expect(shouldRestart(0.5, range)).toBe(false);
  });

  it('takes another tolerance', () => {
    expect(shouldRestart(4.8, range, 0.25)).toBe(true);
  });

  it('is false for a time that is not a number', () => {
    expect(shouldRestart(NaN, range)).toBe(false);
  });
});

describe('isInLoop', () => {
  it('tells times inside the loop from the others', () => {
    const range = { start: 2, end: 5 };
    expect(isInLoop(2, range)).toBe(true);
    expect(isInLoop(4.5, range)).toBe(true);
    expect(isInLoop(1, range)).toBe(false);
    expect(isInLoop(5, range)).toBe(false);
  });
});

describe('LoopRunner', () => {
  let media: FakeMedia;
  let runner: LoopRunner;

  beforeEach(() => {
    media = new FakeMedia();
    runner = new LoopRunner(media);
    runner.configure({ enabled: true, range: { start: 2, end: 5 } });
    media.paused = false;
  });

  it('goes back to the start at the end and keeps playing', () => {
    media.currentTime = 4.99;
    runner.check(4.99);
    expect(media.currentTime).toBe(2);
    expect(media.paused).toBe(false);
    expect(media.pause).not.toHaveBeenCalled();
  });

  it('lets playback inside the loop go on', () => {
    media.currentTime = 3;
    runner.check(3);
    expect(media.currentTime).toBe(3);
  });

  it('does nothing while paused, so stepping past the end is possible', () => {
    media.paused = true;
    media.currentTime = 6;
    runner.check(6);
    expect(media.currentTime).toBe(6);
  });

  it('ignores times from before a seek that is still going on', () => {
    media.seeking = true;
    media.currentTime = 2;
    runner.check(5.2);
    expect(media.currentTime).toBe(2);
  });

  it('does nothing when it is off', () => {
    runner.configure({ enabled: false, range: { start: 2, end: 5 } });
    media.currentTime = 6;
    runner.check(6);
    expect(media.currentTime).toBe(6);
    expect(runner.enabled).toBe(false);
  });

  it('starts again when the recording ends inside the loop', () => {
    runner.configure({ enabled: true, range: { start: 2, end: 10 } });
    media.paused = true;
    media.currentTime = 10;
    runner.ended();
    expect(media.currentTime).toBe(2);
    expect(media.play).toHaveBeenCalled();
  });

  it('lets the recording end when it is off', () => {
    runner.configure({ enabled: false, range: { start: 2, end: 10 } });
    media.paused = true;
    runner.ended();
    expect(media.play).not.toHaveBeenCalled();
  });

  it('survives a refused play()', async () => {
    media.play.mockImplementation(() => Promise.reject(new DOMException('', 'NotAllowedError')));
    media.paused = true;
    runner.ended();
    await Promise.resolve();
    expect(media.paused).toBe(true);
  });
});

describe('clampPause', () => {
  it.each([
    [0, 0],
    [3, 3],
    [2.6, 3],
    [-1, 0],
    [42, MAX_LOOP_PAUSE_SECONDS],
    [NaN, 0],
  ])('%s becomes %s', (seconds, expected) => {
    expect(clampPause(seconds)).toBe(expected);
  });

  it('offers every whole second up to the longest wait', () => {
    expect(LOOP_PAUSE_CHOICES[0]).toBe(0);
    expect(LOOP_PAUSE_CHOICES.at(-1)).toBe(MAX_LOOP_PAUSE_SECONDS);
    expect(LOOP_PAUSE_CHOICES).toHaveLength(MAX_LOOP_PAUSE_SECONDS + 1);
  });
});

describe('LoopRunner with a pause', () => {
  let media: FakeMedia;
  let waits: LoopWait[];
  let runner: LoopRunner;

  beforeEach(() => {
    vi.useFakeTimers();
    media = new FakeMedia();
    waits = [];
    runner = new LoopRunner(media, (wait) => waits.push(wait));
    runner.configure({ enabled: true, range: { start: 2, end: 5 }, pauseSeconds: 3 });
    media.paused = false;
    media.currentTime = 5;
    runner.check(5);
  });
  afterEach(() => vi.useRealTimers());

  it('stands still at the start of the loop and counts down', () => {
    expect(media.pause).toHaveBeenCalled();
    expect(media.currentTime).toBe(2);
    expect(runner.waiting).toBe(true);
    expect(waits.at(-1)).toEqual({ waiting: true, secondsLeft: 3 });
    vi.advanceTimersByTime(1000);
    expect(waits.at(-1)).toEqual({ waiting: true, secondsLeft: 2 });
    vi.advanceTimersByTime(1000);
    expect(waits.at(-1)).toEqual({ waiting: true, secondsLeft: 1 });
    expect(media.play).not.toHaveBeenCalled();
  });

  it('plays the loop again when the countdown is over', () => {
    vi.advanceTimersByTime(3000);
    expect(waits.at(-1)).toEqual({ waiting: false, secondsLeft: 0 });
    expect(runner.waiting).toBe(false);
    expect(media.play).toHaveBeenCalledTimes(1);
    expect(media.paused).toBe(false);
  });

  it('does not start a second wait while it waits', () => {
    media.paused = false;
    runner.check(5);
    runner.ended();
    expect(waits.filter((wait) => wait.secondsLeft === 3)).toHaveLength(1);
  });

  it('stops waiting, paused, when cancelled', () => {
    runner.cancelWait();
    vi.advanceTimersByTime(5000);
    expect(runner.waiting).toBe(false);
    expect(media.play).not.toHaveBeenCalled();
    expect(media.paused).toBe(true);
  });

  it('plays at once when the wait is skipped', () => {
    media.currentTime = 2.2;
    runner.skipWait();
    expect(media.currentTime).toBe(2);
    expect(media.play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(media.play).toHaveBeenCalledTimes(1);
  });

  it('stops waiting when the loop is turned off', () => {
    runner.configure({ enabled: false, range: { start: 2, end: 5 }, pauseSeconds: 3 });
    vi.advanceTimersByTime(5000);
    expect(runner.waiting).toBe(false);
    expect(media.play).not.toHaveBeenCalled();
  });

  it('tells its own seek to the start from a seek somewhere else', () => {
    expect(runner.isForeignSeek(2)).toBe(false);
    expect(runner.isForeignSeek(4)).toBe(true);
    runner.cancelWait();
    expect(runner.isForeignSeek(4)).toBe(false);
  });

  it('waits after the recording itself ended too', () => {
    runner.cancelWait();
    media.paused = true;
    runner.ended();
    expect(runner.waiting).toBe(true);
  });

  it('forgets its timer when disposed', () => {
    runner.dispose();
    vi.advanceTimersByTime(5000);
    expect(media.play).not.toHaveBeenCalled();
  });
});

describe('isLongEnough', () => {
  it('accepts 0.1 s however the difference rounds', () => {
    expect(isLongEnough(7.9, 8)).toBe(true);
    expect(isLongEnough(0, 0.1)).toBe(true);
    expect(isLongEnough(0, 0.09)).toBe(false);
  });
});

describe('dragLoopEdge and loopEdgeBounds', () => {
  const range = { start: 4, end: 8 };

  it('keeps an edge on its side of the other', () => {
    expect(dragLoopEdge(range, 'start', 9, 20)).toEqual({ start: 7.9, end: 8 });
    expect(dragLoopEdge(range, 'end', 1, 20)).toEqual({ start: 4, end: 4.1 });
    expect(dragLoopEdge(range, 'end', 99, 20)).toEqual({ start: 4, end: 20 });
  });

  it('says how far each edge can go', () => {
    expect(loopEdgeBounds(range, 'start', 20).min).toBe(0);
    expect(loopEdgeBounds(range, 'start', 20).max).toBeCloseTo(7.9);
    expect(loopEdgeBounds(range, 'end', 20).min).toBeCloseTo(4.1);
    expect(loopEdgeBounds(range, 'end', 20).max).toBe(20);
  });
});

describe('loopBetween', () => {
  it('puts the earlier moment first and keeps the shortest part', () => {
    expect(loopBetween(9, 3, 20)).toEqual({ start: 3, end: 9 });
    expect(loopBetween(5, 5, 20)).toEqual({ start: 5, end: 5.1 });
  });
});

describe('isLongEnough at the edge of rounding', () => {
  it('takes 0.1 s however it was calculated, but nothing shorter by a real amount', () => {
    expect(isLongEnough(4, 4.1)).toBe(true);
    expect(isLongEnough(19.9, 20)).toBe(true);
    expect(isLongEnough(0, MIN_LOOP_SECONDS)).toBe(true);
    expect(isLongEnough(0, 0.0999)).toBe(false);
    expect(isLongEnough(5, 5)).toBe(false);
    expect(isLongEnough(6, 5)).toBe(false);
  });

  it('is false for numbers that are not numbers', () => {
    expect(isLongEnough(NaN, 5)).toBe(false);
    expect(isLongEnough(0, NaN)).toBe(false);
  });
});

describe('loopEdgeBounds', () => {
  it('lets the start go from 0 up to the shortest part before the end', () => {
    const bounds = loopEdgeBounds({ start: 4, end: 8 }, 'start', 20);
    expect(bounds.min).toBe(0);
    expect(bounds.max).toBeCloseTo(7.9, 10);
  });

  it('lets the end go from the shortest part after the start to the end of the recording', () => {
    const bounds = loopEdgeBounds({ start: 4, end: 8 }, 'end', 20);
    expect(bounds.min).toBeCloseTo(4.1, 10);
    expect(bounds.max).toBe(20);
  });

  it('gives the whole recording to an edge of a loop that is the whole recording', () => {
    const whole = { start: 0, end: 20 };
    expect(loopEdgeBounds(whole, 'start', 20).max).toBeCloseTo(19.9, 10);
    expect(loopEdgeBounds(whole, 'end', 20).min).toBeCloseTo(0.1, 10);
  });

  it('never goes below 0 for the start or above the length for the end', () => {
    expect(loopEdgeBounds({ start: 0, end: 0.05 }, 'start', 20).max).toBe(0);
    expect(loopEdgeBounds({ start: 19.99, end: 20 }, 'end', 20).min).toBe(20);
  });

  it('is 0 to 0 for an end while the length is unknown', () => {
    for (const duration of [0, NaN, -3, Infinity]) {
      expect(loopEdgeBounds({ start: 4, end: 8 }, 'end', duration), String(duration)).toEqual({
        min: 0,
        max: 0,
      });
    }
  });
});

describe('dragLoopEdge', () => {
  const range = { start: 4, end: 8 };

  it('puts the start where it is dragged, before the end', () => {
    expect(dragLoopEdge(range, 'start', 5.5, 20)).toEqual({ start: 5.5, end: 8 });
    expect(dragLoopEdge(range, 'start', 0, 20)).toEqual({ start: 0, end: 8 });
  });

  it('puts the end where it is dragged, after the start', () => {
    expect(dragLoopEdge(range, 'end', 12, 20)).toEqual({ start: 4, end: 12 });
    expect(dragLoopEdge(range, 'end', 20, 20)).toEqual({ start: 4, end: 20 });
  });

  it('keeps the start inside the recording', () => {
    expect(dragLoopEdge(range, 'start', -9, 20).start).toBe(0);
    expect(dragLoopEdge(range, 'start', -9, 20).end).toBe(8);
  });

  it('keeps the end inside the recording', () => {
    expect(dragLoopEdge(range, 'end', 99, 20)).toEqual({ start: 4, end: 20 });
  });

  it('stops the start at the shortest part before the end, and leaves the end alone', () => {
    const next = dragLoopEdge(range, 'start', 15, 20);
    expect(next.end).toBe(8);
    expect(next.start).toBeCloseTo(7.9, 10);
  });

  it('stops the end at the shortest part after the start, and leaves the start alone', () => {
    const next = dragLoopEdge(range, 'end', 1, 20);
    expect(next.start).toBe(4);
    expect(next.end).toBeCloseTo(4.1, 10);
  });

  it('never moves the other edge, whatever the 0.1 s grid position (rounding of 0.1)', () => {
    for (let tenths = 0; tenths <= 190; tenths++) {
      const start = tenths / 10;
      const end = Math.min(20, start + 0.1 * (1 + (tenths % 7)));
      if (end - start < 0.1) continue;
      const loop = { start, end };
      const farRight = dragLoopEdge(loop, 'start', 1000, 20);
      expect(farRight.end, `start ${start} end ${end}`).toBe(end);
      expect(farRight.end - farRight.start).toBeGreaterThan(0.0999999);
      const farLeft = dragLoopEdge(loop, 'end', -1000, 20);
      expect(farLeft.start, `start ${start} end ${end}`).toBe(start);
      expect(farLeft.end - farLeft.start).toBeGreaterThan(0.0999999);
    }
  });

  it('keeps the range when the time is not a number', () => {
    expect(dragLoopEdge(range, 'start', NaN, 20)).toEqual(range);
    expect(dragLoopEdge(range, 'end', NaN, 20)).toEqual(range);
  });

  it('works in a recording only just longer than the shortest part', () => {
    const tiny = { start: 0, end: 0.15 };
    const start = dragLoopEdge(tiny, 'start', 5, 0.15);
    expect(start.end).toBe(0.15);
    expect(start.end - start.start).toBeGreaterThan(0.0999999);
    const end = dragLoopEdge(tiny, 'end', -5, 0.15);
    expect(end.start).toBe(0);
    expect(end.end).toBeCloseTo(0.1, 10);
  });

  it('gives an empty range while the length is unknown', () => {
    expect(dragLoopEdge(range, 'start', 3, 0)).toEqual({ start: 0, end: 0 });
    expect(dragLoopEdge(range, 'end', 3, 0)).toEqual({ start: 0, end: 0 });
    expect(dragLoopEdge(range, 'end', 3, NaN)).toEqual({ start: 0, end: 0 });
  });
});

describe('loopBetween', () => {
  it('is the part from the first moment to the second', () => {
    expect(loopBetween(3, 9, 20)).toEqual({ start: 3, end: 9 });
  });

  it('swaps the moments when the second comes first (a drag backwards)', () => {
    expect(loopBetween(9, 3, 20)).toEqual({ start: 3, end: 9 });
    expect(loopBetween(20, 0, 20)).toEqual({ start: 0, end: 20 });
  });

  it('keeps it inside the recording', () => {
    expect(loopBetween(15, 30, 20)).toEqual({ start: 15, end: 20 });
    expect(loopBetween(-5, 3, 20)).toEqual({ start: 0, end: 3 });
    expect(loopBetween(-5, 99, 20)).toEqual({ start: 0, end: 20 });
  });

  it('makes a part that is too short the shortest part, from the first moment on', () => {
    const same = loopBetween(5, 5, 20);
    expect(same.start).toBe(5);
    expect(same.end).toBeCloseTo(5.1, 10);
    const close = loopBetween(6.02, 6, 20);
    expect(close.start).toBe(6);
    expect(close.end).toBeCloseTo(6.1, 10);
  });

  it('moves a part that is too short at the very end earlier instead', () => {
    const atEnd = loopBetween(20, 20, 20);
    expect(atEnd.end).toBe(20);
    expect(atEnd.start).toBeCloseTo(19.9, 10);
    const near = loopBetween(19.98, 19.99, 20);
    expect(near.end).toBe(20);
    expect(near.start).toBeCloseTo(19.9, 10);
  });

  it('is the shortest part at the start of a short recording', () => {
    expect(loopBetween(0, 0, 0.5).start).toBe(0);
    expect(loopBetween(0, 0, 0.5).end).toBeCloseTo(0.1, 10);
  });

  it('is empty while the length is unknown', () => {
    expect(loopBetween(2, 5, 0)).toEqual({ start: 0, end: 0 });
    expect(loopBetween(2, 5, NaN)).toEqual({ start: 0, end: 0 });
  });

  it('takes the whole recording when a moment is not a number', () => {
    expect(loopBetween(NaN, 5, 20)).toEqual({ start: 0, end: 20 });
  });
});
