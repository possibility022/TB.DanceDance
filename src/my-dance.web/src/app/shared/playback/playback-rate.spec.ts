import {
  MAX_PLAYBACK_RATE,
  MIN_PLAYBACK_RATE,
  clampRate,
  rateLabel,
  stepRate,
} from './playback-rate';

describe('clampRate', () => {
  it.each([
    [1, 1],
    [0.1, MIN_PLAYBACK_RATE],
    [5, MAX_PLAYBACK_RATE],
    [0.333333, 0.33],
  ])('%s becomes %s', (rate, expected) => {
    expect(clampRate(rate)).toBe(expected);
  });

  it('has no value for a number that is not one', () => {
    expect(clampRate(NaN)).toBeNull();
    expect(clampRate(Infinity)).toBeNull();
  });
});

describe('stepRate', () => {
  it.each([
    [1, 1, 1.05],
    [1, -1, 0.95],
    [0.3, -1, 0.25],
    [0.15, 1, 0.3],
    [0.93, 1, 0.95],
    [0.93, -1, 0.9],
  ] as const)('from %s in direction %s is %s', (rate, direction, expected) => {
    expect(stepRate(rate, direction)).toBe(expected);
  });

  it('stops at the limits', () => {
    expect(stepRate(MIN_PLAYBACK_RATE, -1)).toBe(MIN_PLAYBACK_RATE);
    expect(stepRate(MAX_PLAYBACK_RATE, 1)).toBe(MAX_PLAYBACK_RATE);
  });

  it('walks the whole range without drifting off the grid', () => {
    let rate = MIN_PLAYBACK_RATE;
    for (let i = 0; i < 35; i++) rate = stepRate(rate, 1);
    expect(rate).toBe(MAX_PLAYBACK_RATE);
    for (let i = 0; i < 35; i++) rate = stepRate(rate, -1);
    expect(rate).toBe(MIN_PLAYBACK_RATE);
  });

  it('starts from normal speed when the speed is not a number', () => {
    expect(stepRate(NaN, 1)).toBe(1.05);
  });
});

describe('rateLabel', () => {
  it.each([
    [1, '1x'],
    [0.75, '0.75x'],
    [1.2345, '1.23x'],
  ])('%s is %s', (rate, expected) => {
    expect(rateLabel(rate)).toBe(expected);
  });
});
