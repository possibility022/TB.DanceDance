import { DurationPipe, formatDuration } from './duration.pipe';

describe('formatDuration', () => {
  it('reads a .NET TimeSpan, with or without fractions and days', () => {
    expect(formatDuration('00:01:47.8220000')).toBe('1:48');
    expect(formatDuration('01:02:03')).toBe('1:02:03');
    expect(formatDuration('1.00:00:10')).toBe('24:00:10');
  });

  it('reads ISO 8601 and plain seconds', () => {
    expect(formatDuration('PT1M5S')).toBe('1:05');
    expect(formatDuration('65')).toBe('1:05');
  });

  it('shows an unknown format as given and a missing value as nothing', () => {
    expect(formatDuration('soon')).toBe('soon');
    expect(formatDuration(undefined)).toBe('');
    expect(formatDuration('  ')).toBe('');
  });
});

describe('DurationPipe', () => {
  it('formats through formatDuration and treats null as missing', () => {
    const pipe = new DurationPipe();
    expect(pipe.transform('00:03:05')).toBe('3:05');
    expect(pipe.transform(null)).toBe('');
  });
});
