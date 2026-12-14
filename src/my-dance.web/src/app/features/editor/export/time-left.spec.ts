import { TimeLeft } from './time-left';

describe('TimeLeft', () => {
  it('says nothing at first, then estimates from the speed', () => {
    const timeLeft = new TimeLeft(0);
    expect(timeLeft.update(0.001, 100)).toBeNull();
    let last: number | null = null;
    for (let time = 200; time <= 20_000; time += 100) last = timeLeft.update(time / 100_000, time);
    expect(last).toBeCloseTo(80, 5);
  });

  it('smooths short pauses and follows lasting changes', () => {
    const timeLeft = new TimeLeft(0);
    for (let time = 100; time <= 20_000; time += 100) timeLeft.update(time / 100_000, time);
    expect(timeLeft.update(0.2, 21_000)).toBeLessThan(100);
    let last: number | null = null;
    for (let i = 1; i <= 600; i++) last = timeLeft.update(0.2 + i * 0.0005, 21_000 + i * 100);
    // 0.005 per second with half of the work left.
    expect(last).toBeGreaterThan(95);
    expect(last).toBeLessThan(101);
  });

  it('does not divide by zero when nothing happens', () => {
    expect(new TimeLeft(0).update(0, 60_000)).toBeNull();
  });
});
