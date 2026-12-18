import {
  LOOP_END_TOLERANCE,
  LOOP_PAUSE_CHOICES,
  LoopMedia,
  LoopRunner,
  LoopWait,
  MAX_LOOP_PAUSE_SECONDS,
  MIN_LOOP_SECONDS,
  QUICK_LOOP_SECONDS,
  clampPause,
  fitLoop,
  fullRange,
  isInLoop,
  isUsableDuration,
  loopFrom,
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

describe('loopFrom', () => {
  it('starts at the time and lasts as long as asked', () => {
    expect(loopFrom(3, 5, 20)).toEqual({ start: 3, end: 8 });
  });

  it('starts earlier near the end instead of getting shorter', () => {
    expect(loopFrom(18, 5, 20)).toEqual({ start: 15, end: 20 });
    expect(loopFrom(20, 5, 20)).toEqual({ start: 15, end: 20 });
  });

  it('starts at 0 for a time before the start or not a number', () => {
    expect(loopFrom(-4, 5, 20)).toEqual({ start: 0, end: 5 });
    expect(loopFrom(NaN, 5, 20)).toEqual({ start: 0, end: 5 });
  });

  it('is the whole recording when it is shorter than the loop', () => {
    expect(loopFrom(1, 5, 3)).toEqual({ start: 0, end: 3 });
    expect(loopFrom(1, QUICK_LOOP_SECONDS, 3)).toEqual({ start: 0, end: 3 });
  });

  it('is 5 seconds for the quick loop', () => {
    expect(QUICK_LOOP_SECONDS).toBe(5);
    expect(loopFrom(10, QUICK_LOOP_SECONDS, 60)).toEqual({ start: 10, end: 15 });
  });

  it('never makes a loop shorter than the shortest', () => {
    const range = loopFrom(1, 0, 20);
    expect(range.end - range.start).toBeCloseTo(MIN_LOOP_SECONDS);
    expect(range.start).toBe(1);
  });

  it('gives an empty range while the length is unknown', () => {
    expect(loopFrom(1, 5, 0)).toEqual({ start: 0, end: 0 });
    expect(loopFrom(1, 5, NaN)).toEqual({ start: 0, end: 0 });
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
