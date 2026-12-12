import { FakeVideo, settle } from './test-video';
import { VideoSlot } from './video-slot';

/** Like a real <video>, which refuses a time that is not a number. */
class StrictVideo extends FakeVideo {
  override get currentTime(): number {
    return super.currentTime;
  }
  override set currentTime(time: number) {
    if (!Number.isFinite(time)) throw new TypeError('The provided double value is non-finite.');
    super.currentTime = time;
  }
}

describe('VideoSlot', () => {
  let video: StrictVideo;
  let slot: VideoSlot;
  let changes: number;

  beforeEach(() => {
    video = new StrictVideo();
    changes = 0;
    slot = new VideoSlot(
      video as unknown as HTMLVideoElement,
      { streamUrl: async (id) => id, whyRefused: async () => 'network' },
      { changed: () => changes++, failed: () => undefined },
    );
  });

  afterEach(() => slot.destroy());

  async function settleAt(sourceId: string, time: number): Promise<void> {
    slot.moveTo(sourceId, time);
    await settle();
    video.respond();
    await settle();
    expect(slot.settled).toBe(true);
  }

  it('goes back to where it stopped when the file is loaded again after an error', async () => {
    await settleAt('a', 5);
    slot.play();
    video.advance(2);
    slot.stop();
    video.fail(2);
    await settle();
    expect(() => video.respond()).not.toThrow();
    await settle();
    expect(video.seeks.at(-1)).toBe(7);
    expect(slot.settled).toBe(true);
  });

  it('does not seek when the file loads while it plays', async () => {
    await settleAt('a', 5);
    slot.play();
    expect(() => video.dispatchEvent(new Event('loadedmetadata'))).not.toThrow();
    expect(video.seeks).toEqual([5]);
  });
});
