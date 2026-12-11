import { FakeVideo, settle } from './test-video';
import { VideoThumbnails } from './thumbnails';

describe('VideoThumbnails', () => {
  let videos: FakeVideo[];
  let thumbnails: VideoThumbnails;
  const { signal } = new AbortController();

  beforeEach(() => {
    videos = [];
    const context = { drawImage: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    vi.stubGlobal('createImageBitmap', async () => ({}));
    thumbnails = new VideoThumbnails(
      { streamUrl: async (id) => id, whyRefused: async () => 'network' },
      () => {
        const video = new FakeVideo();
        videos.push(video);
        return video as unknown as HTMLVideoElement;
      },
    );
  });

  afterEach(() => {
    thumbnails.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function respond(times = 1): Promise<void> {
    for (let i = 0; i < times; i++) {
      await settle();
      for (const video of videos) video.respond();
      await settle();
    }
  }

  it('takes the newest request first', async () => {
    const order: number[] = [];
    for (const time of [1, 2, 3]) {
      void thumbnails.get('a', time, signal).then(() => order.push(time));
    }
    await respond(6);
    // The first one had started before the others came.
    expect(order).toEqual([1, 3, 2]);
  });

  it('shares a picture between nearby times and remembers it', async () => {
    const both = [thumbnails.get('a', 1, signal), thumbnails.get('a', 1.2, signal)];
    await respond(3);
    const [first, second] = await Promise.all(both);
    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(await thumbnails.get('a', 0.9, signal)).toBe(first);
    expect(videos.flatMap((video) => video.seeks)).toEqual([1]);
  });

  it('uses one video per source and two at most', async () => {
    const pictures = ['a', 'a', 'b', 'c'].map((id, i) => thumbnails.get(id, i, signal));
    await settle();
    expect(videos.map((video) => video.src)).toEqual(['a', 'b']);
    await respond(6);
    expect(await Promise.all(pictures)).not.toContain(null);
  });

  it('skips requests that are no longer wanted', async () => {
    const controller = new AbortController();
    const wanted = thumbnails.get('a', 1, signal);
    const unwanted = thumbnails.get('a', 9, controller.signal);
    controller.abort();
    expect(await unwanted).toBeNull();
    await respond(3);
    expect(await wanted).not.toBeNull();
    expect(videos.flatMap((video) => video.seeks)).toEqual([1]);
  });

  it('waits while playback needs the network', async () => {
    thumbnails.setPaused(true);
    const picture = thumbnails.get('a', 1, signal);
    await respond();
    expect(videos.some((video) => video.src)).toBe(false);
    thumbnails.setPaused(false);
    await respond(2);
    expect(await picture).not.toBeNull();
  });

  it('gives null for a source that does not load, until it is tried again', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
    const picture = thumbnails.get('a', 1, signal);
    await settle();
    videos[0].fail(4);
    await settle();
    videos[0].fail(4);
    expect(await picture).toBeNull();
    expect(await thumbnails.get('a', 5, signal)).toBeNull();
    thumbnails.retry('a');
    const again = thumbnails.get('a', 5, signal);
    await respond(2);
    expect(await again).not.toBeNull();
  });

  it('answers open requests when destroyed', async () => {
    const picture = thumbnails.get('a', 1, signal);
    thumbnails.destroy();
    expect(await picture).toBeNull();
  });
});
