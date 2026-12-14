/** Lets async code wait until something that callbacks change has become true. */
export class Wake {
  private waiting: (() => void)[] = [];

  readonly notify = (): void => {
    const waiting = this.waiting;
    this.waiting = [];
    for (const resume of waiting) resume();
  };

  async until(condition: () => boolean): Promise<void> {
    while (!condition()) await new Promise<void>((resume) => this.waiting.push(resume));
  }
}
