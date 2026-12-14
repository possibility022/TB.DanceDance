import { ThumbnailOptions } from './preview-types';
import { FakeVideo, settle } from './test-video';
import { VideoThumbnails } from './thumbnails';

describe('VideoThumbnails', () => {
  let videos: FakeVideo[];
  let thumbnails: VideoThumbnails;
  const options = (more: Partial<ThumbnailOptions> = {}): ThumbnailOptions => ({
    signal: new AbortController().signal,
    rank: 0,
    onNearer: () => undefined,
    ...more,
  });

  beforeEach(() => {
    videos = [];
    const context = { drawImage: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    vi.stubGlobal('createImageBitmap', async () => ({ at: videos[0].currentTime }));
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

  it('takes the lowest rank first, and equal ones in the order of asking', async () => {
    const order: number[] = [];
    for (const [time, rank] of [
      [1, 0],
      [2, 3],
      [3, 1],
      [4, 3],
      [5, 0],
    ]) {
      void thumbnails.get('a', time, options({ rank })).then(() => order.push(time));
    }
    await respond(8);
    expect(order).toEqual([1, 5, 3, 2, 4]);
  });

  it('offers pictures from nearby until the right one is there', async () => {
    const offered: unknown[] = [];
    const onNearer = (picture: ImageBitmap) => offered.push(picture);
    expect(thumbnails.nearest('a', 9)).toBeNull();
    const pictures = [1, 8, 20].map((time) => thumbnails.get('a', time, options()));
    pictures.push(thumbnails.get('b', 9, options({ rank: 5 })));
    const wanted = thumbnails.get('a', 9, options({ rank: 9, onNearer }));
    await respond(10);
    expect(offered).toEqual([{ at: 1 }, { at: 8 }]);
    expect(await wanted).toEqual({ at: 9 });
    expect(thumbnails.nearest('a', 100)).toEqual({ at: 20 });
    expect(thumbnails.nearest('c', 1)).toBeNull();
    expect(await Promise.all(pictures)).not.toContain(null);
  });

  it('shares a picture between nearby times and remembers it', async () => {
    const both = [thumbnails.get('a', 1, options()), thumbnails.get('a', 1.2, options())];
    await respond(3);
    const [first, second] = await Promise.all(both);
    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(await thumbnails.get('a', 0.9, options())).toBe(first);
    expect(videos.flatMap((video) => video.seeks)).toEqual([1]);
  });

  it('uses one video per source and two at most', async () => {
    const pictures = ['a', 'a', 'b', 'c'].map((id, i) => thumbnails.get(id, i, options()));
    await settle();
    expect(videos.map((video) => video.src)).toEqual(['a', 'b']);
    await respond(6);
    expect(await Promise.all(pictures)).not.toContain(null);
  });

  it('skips requests that are no longer wanted', async () => {
    const controller = new AbortController();
    const wanted = thumbnails.get('a', 1, options());
    const unwanted = thumbnails.get('a', 9, options({ signal: controller.signal }));
    controller.abort();
    expect(await unwanted).toBeNull();
    await respond(3);
    expect(await wanted).not.toBeNull();
    expect(videos.flatMap((video) => video.seeks)).toEqual([1]);
  });

  it('waits while playback needs the network', async () => {
    thumbnails.setPaused(true);
    const picture = thumbnails.get('a', 1, options());
    await respond();
    expect(videos.some((video) => video.src)).toBe(false);
    thumbnails.setPaused(false);
    await respond(2);
    expect(await picture).not.toBeNull();
  });

  it('gives null for a source that does not load, until it is tried again', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
    const picture = thumbnails.get('a', 1, options());
    await settle();
    videos[0].fail(4);
    await settle();
    videos[0].fail(4);
    expect(await picture).toBeNull();
    expect(await thumbnails.get('a', 5, options())).toBeNull();
    expect(thumbnails.version()).toBe(0);
    thumbnails.retry('a');
    expect(thumbnails.version()).toBe(1);
    thumbnails.retry('a');
    expect(thumbnails.version()).toBe(1);
    const again = thumbnails.get('a', 5, options());
    await respond(2);
    expect(await again).not.toBeNull();
  });

  it('answers open requests when destroyed', async () => {
    const picture = thumbnails.get('a', 1, options());
    thumbnails.destroy();
    expect(await picture).toBeNull();
  });
});
