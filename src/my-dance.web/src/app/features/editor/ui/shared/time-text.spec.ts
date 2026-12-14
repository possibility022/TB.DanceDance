import { formatExactTime, parseTime } from './time-text';

describe('parseTime', () => {
  it.each([
    ['83.5', 83.5],
    ['1:23.5', 83.5],
    ['1:02:03.5', 3723.5],
    [' 0:05 ', 5],
    ['90:00', 5400],
    ['1:23,5', 83.5],
    ['7.', 7],
  ])('reads %s', (text, seconds) => {
    expect(parseTime(text)).toBeCloseTo(seconds, 9);
  });

  it.each(['', 'abc', '-1', '1:75', '1:60:00', '1:2:3:4', '1e3', '.5x'])('rejects "%s"', (text) => {
    expect(parseTime(text)).toBeNull();
  });
});

describe('formatExactTime', () => {
  it.each([
    [0, '0:00.00'],
    [83.456, '1:23.46'],
    [59.999, '1:00.00'],
    [3723.5, '1:02:03.50'],
    [NaN, '0:00.00'],
  ])('writes %s', (seconds, text) => {
    expect(formatExactTime(seconds)).toBe(text);
  });
});
