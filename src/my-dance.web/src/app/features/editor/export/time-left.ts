/** Nothing is shown before this, because the first frames say little about the speed. */
const MIN_ELAPSED_MS = 3000;
/** How long it takes for a change of speed to show. */
const SMOOTHING_MS = 10_000;

/** Estimates the remaining time from the recent speed. */
export class TimeLeft {
  private last: { readonly progress: number; readonly time: number };
  /** Progress per millisecond. */
  private speed = 0;

  constructor(private readonly startTime: number) {
    this.last = { progress: 0, time: startTime };
  }

  /** Seconds, or null when it is too early to tell. */
  update(progress: number, time: number): number | null {
    const elapsed = time - this.last.time;
    if (elapsed > 0) {
      const current = (progress - this.last.progress) / elapsed;
      // In the beginning this is the plain average.
      const weight = Math.max(
        elapsed / (time - this.startTime),
        1 - Math.exp(-elapsed / SMOOTHING_MS),
      );
      this.speed += (current - this.speed) * weight;
      this.last = { progress, time };
    }
    if (time - this.startTime < MIN_ELAPSED_MS || this.speed <= 0) return null;
    return (1 - progress) / this.speed / 1000;
  }
}
