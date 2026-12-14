import { Wake } from './wake';

/** Seconds. The track that is ahead waits in memory until the other one has caught up. */
const MAX_LEAD = 5;

/** Keeps sound and picture within a few seconds of each other. */
export class Pace {
  private readonly wake = new Wake();
  private readonly reached;
  private isStopped = false;

  constructor(hasAudio: boolean) {
    this.reached = { video: 0, audio: hasAudio ? 0 : Infinity };
  }

  async advance(track: 'video' | 'audio', seconds: number, signal: AbortSignal): Promise<void> {
    this.reached[track] = seconds;
    this.wake.notify();
    const other = track === 'video' ? 'audio' : 'video';
    await this.wake.until(() => this.isStopped || seconds - this.reached[other] < MAX_LEAD);
    signal.throwIfAborted();
  }

  end(track: 'video' | 'audio'): void {
    this.reached[track] = Infinity;
    this.wake.notify();
  }

  stop(): void {
    this.isStopped = true;
    this.wake.notify();
  }
}
