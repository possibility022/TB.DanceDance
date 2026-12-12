import { Pace } from './pace';

describe('Pace', () => {
  const { signal } = new AbortController();

  it('holds the faster track until the other one follows or ends', async () => {
    const pace = new Pace(true);
    await pace.advance('video', 4, signal);
    const done: string[] = [];
    const waiting = pace.advance('video', 9, signal).then(() => done.push('video'));
    await pace.advance('audio', 3, signal).then(() => done.push('audio'));
    await pace.advance('audio', 5, signal);
    await waiting;
    expect(done).toEqual(['audio', 'video']);

    pace.end('audio');
    await pace.advance('video', 1000, signal);
  });

  it('never waits without sound, or after a stop', async () => {
    await new Pace(false).advance('video', 1000, signal);
    const pace = new Pace(true);
    const waiting = pace.advance('audio', 1000, signal);
    pace.stop();
    await waiting;
  });
});
