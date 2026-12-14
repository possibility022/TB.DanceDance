import { Clip } from '../model/project';
import { VideoPreviewPlayer } from './player';
import { RefusalReason } from './preview-types';
import { FakeVideo, settle, testClip, testProject } from './test-video';

const BLOCKED = new DOMException('Blocked', 'NotAllowedError');

describe('VideoPreviewPlayer', () => {
  let videos: FakeVideo[];
  let urls: string[];
  let streamUrl: (id: string) => Promise<string>;
  let reason: RefusalReason;
  let frames: Map<number, () => void>;
  let player: VideoPreviewPlayer;
  let drawn: unknown[];
  let busy: boolean;

  beforeEach(() => {
    videos = [];
    urls = [];
    drawn = [];
    busy = false;
    frames = new Map();
    let lastFrame = 0;
    streamUrl = async (id) => `${id}?${urls.length}`;
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
      frames.set(++lastFrame, callback);
      return lastFrame;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    player = new VideoPreviewPlayer(
      {
        streamUrl: (id) => {
          urls.push(id);
          return streamUrl(id);
        },
        whyRefused: async () => reason,
      },
      () => {
        const video = new FakeVideo();
        videos.push(video);
        return video as unknown as HTMLVideoElement;
      },
      { busy: (value) => (busy = value), retried: () => undefined },
    );
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_target, name) =>
        name === 'drawImage' ? (image: unknown) => drawn.push(image) : () => undefined,
      set: () => true,
    });
    player.attach({
      width: 640,
      height: 360,
      clientWidth: 640,
      clientHeight: 360,
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement);
  });

  afterEach(() => {
    player.destroy();
    vi.unstubAllGlobals();
  });

  /** Every server request and seek is answered. */
  async function respond(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      await settle();
      for (const video of videos) video.respond();
    }
  }

  async function open(...clips: Clip[]): Promise<void> {
    player.setProject(testProject(clips));
    await respond();
  }

  function tick(seconds = 0): void {
    for (const video of videos) video.advance(seconds);
    const due = [...frames.values()];
    frames.clear();
    for (const callback of due) callback();
  }

  const using = (sourceId: string) => videos.find((video) => video.src.startsWith(sourceId))!;
  const playing = () => videos.filter((video) => !video.paused);

  it('shows the first picture once it is loaded', async () => {
    expect(player.state()).toBe('empty');
    player.setProject(testProject([testClip('a', 1, 3)]));
    expect(player.state()).toBe('loading');
    await respond();
    expect(player.state()).toBe('ready');
    expect(using('a').currentTime).toBeCloseTo(1.001);
    expect(drawn.at(-1)).toBe(using('a'));
    expect(player.duration()).toBe(2);
  });

  it('gives the time of the video, and stands still while the video does', async () => {
    await open(testClip('a', 1, 5, { speed: 2 }));
    await player.play();
    expect(using('a').playbackRate).toBe(2);
    expect(using('a').preservesPitch).toBe(true);
    tick(0.5);
    expect(player.time()).toBeCloseTo(0.5, 2);
    tick(0);
    expect(player.time()).toBeCloseTo(0.5, 2);
  });

  it('changes to the prepared video at a cut, with one sound at a time', async () => {
    await open(testClip('a', 1, 2), testClip('b', 5, 6, { volume: 0.4 }));
    expect(using('b').currentTime).toBeCloseTo(5.001);
    await player.play();
    tick(0.5);
    expect(playing()).toEqual([using('a')]);
    tick(0.5);
    expect(playing()).toEqual([using('b')]);
    expect(using('b').volume).toBe(0.4);
    expect(using('b').seeks).toHaveLength(1);
    expect(player.time()).toBeCloseTo(1, 2);
    expect(drawn.at(-1)).toBe(using('b'));
  });

  it('plays on through a split without a seek, with the settings of the next clip', async () => {
    await open(testClip('a', 1, 2), testClip('a', 2, 3, { muted: true, speed: 0.5 }));
    await player.play();
    tick(1);
    const [video] = playing();
    expect(video.seeks).toHaveLength(1);
    expect(video.muted).toBe(true);
    expect(video.playbackRate).toBe(0.5);
    tick(0.5);
    expect(player.time()).toBeCloseTo(1.5, 2);
  });

  it('waits at a cut until the next video is there', async () => {
    player.setProject(testProject([testClip('a', 1, 2), testClip('b', 5, 6)]));
    await settle();
    using('a').respond();
    await player.play();
    tick(1);
    tick(1);
    expect(playing()).toEqual([]);
    expect(player.time()).toBe(1);
    expect(player.playing()).toBe(true);
    expect(busy).toBe(true);
    await respond();
    tick(0.25);
    expect(playing()).toEqual([using('b')]);
    expect(player.time()).toBeCloseTo(1.25, 2);
  });

  it('stops on the last frame, and starts again from the beginning', async () => {
    await open(testClip('a', 1, 2));
    await player.play();
    tick(1.1);
    expect(player.playing()).toBe(false);
    expect(player.time()).toBe(1);
    await respond();
    expect(using('a').currentTime).toBeCloseTo(1.999);
    expect(playing()).toEqual([]);
    await player.play();
    expect(player.time()).toBe(0);
  });

  it('goes on when the file ends before the clip does', async () => {
    await open(testClip('a', 1, 2), testClip('b', 0, 1));
    await player.play();
    using('a').ended = true;
    tick(0.9);
    expect(playing()).toEqual([using('b')]);
  });

  it('skips the positions in between when seeks come faster than pictures', async () => {
    await open(testClip('a', 0, 50));
    for (let time = 1; time <= 30; time++) player.seek(time);
    await respond();
    expect(using('a').seeks.map(Math.floor)).toEqual([0, 1, 30]);
    expect(player.time()).toBe(30);
  });

  it('does not seek for changes of sound, captions or framing during playback', async () => {
    const clip = testClip('a', 1, 5);
    await open(clip);
    await player.play();
    tick(1);
    player.setProject(testProject([{ ...clip, volume: 0.2, mirrored: true, out: 4 }]));
    const video = using('a');
    expect(video.seeks).toHaveLength(1);
    expect(video.paused).toBe(false);
    expect(video.volume).toBe(0.2);
    expect(player.duration()).toBe(3);
  });

  it('keeps the playhead on the same time when an edit moves the footage', async () => {
    const [a, b] = [testClip('a', 0, 4), testClip('b', 0, 4)];
    await open(a, b);
    await player.play();
    tick(1);
    player.setProject(testProject([b, a]));
    await respond();
    tick(0.5);
    expect(player.time()).toBeCloseTo(1.5, 1);
    expect(playing()).toEqual([using('b')]);
    player.setProject(testProject([{ ...b, out: 0.5 }]));
    expect(player.time()).toBe(0.5);
  });

  it('shows a source moment without moving the playhead', async () => {
    const [a, b] = [testClip('a', 0, 4), testClip('b', 2, 4)];
    await open(a, b);
    player.seek(1);
    player.showSourceMoment({ clipId: b.id, sourceTime: 1 });
    await respond();
    expect(player.time()).toBe(1);
    expect(drawn.at(-1)).toBe(using('b'));
    expect(using('b').currentTime).toBeCloseTo(1.001);
    player.showSourceMoment(null);
    expect(drawn.at(-1)).toBe(using('a'));
  });

  it('reports blocked playback and tries again on the next tap', async () => {
    await open(testClip('a', 0, 4));
    for (const video of videos) video.playError = BLOCKED;
    await player.play();
    await settle();
    expect(player.playing()).toBe(false);
    expect(player.problems().get('a')).toBe('blocked-autoplay');
    expect(player.state()).toBe('ready');
    for (const video of videos) video.playError = null;
    await player.play();
    await respond();
    tick();
    expect(player.problems().size).toBe(0);
    expect(playing()).toEqual([using('a')]);
  });

  it('gets a new URL after an error and goes on from the same place', async () => {
    await open(testClip('a', 1, 5));
    await player.play();
    tick(2);
    using('a').fail(2);
    expect(busy).toBe(true);
    await respond();
    tick(0.5);
    expect(urls).toEqual(['a', 'a']);
    expect(player.problems().size).toBe(0);
    expect(player.time()).toBeCloseTo(2.5, 1);
  });

  it.each([
    [404, 4, 'not-found'],
    [500, 4, 'network'],
    [206, 4, 'unsupported'],
    [206, 3, 'unsupported'],
    [206, 2, 'network'],
  ])('answer %i with media error %i after a new URL means %s', async (status, code, problem) => {
    vi.stubGlobal('fetch', async () => new Response(null, { status }));
    player.setProject(testProject([testClip('a', 0, 4)]));
    await settle();
    using('a').fail(code);
    await settle();
    using('a').fail(code);
    await settle();
    expect(player.problems().get('a')).toBe(problem);
    expect(player.state()).toBe('error');
    expect(urls).toHaveLength(2);

    player.retry('a');
    await respond();
    expect(player.state()).toBe('ready');
  });

  it.each<RefusalReason>(['unauthorized', 'not-found', 'network'])(
    'asks why when the new URL is refused: %s',
    async (answer) => {
      reason = answer;
      vi.stubGlobal('fetch', async () => new Response(null, { status: 401 }));
      player.setProject(testProject([testClip('a', 0, 4)]));
      for (let i = 0; i < 2; i++) {
        await settle();
        using('a').fail(4);
      }
      await settle();
      expect(player.problems().get('a')).toBe(answer);
    },
  );

  it('reports an expired session when there is no URL', async () => {
    streamUrl = () => Promise.reject(new Error('signed out'));
    player.setProject(testProject([testClip('a', 0, 4)]));
    await settle();
    expect(player.problems().get('a')).toBe('unauthorized');
  });

  it('becomes empty when the last clip is deleted during playback', async () => {
    await open(testClip('a', 0, 4));
    await player.play();
    tick(1);
    player.setProject(testProject([]));
    expect(player.state()).toBe('empty');
    expect(player.playing()).toBe(false);
    expect(player.time()).toBe(0);
    expect(videos.every((video) => video.paused && video.src === '')).toBe(true);
  });

  it('lets go of everything when destroyed', async () => {
    await open(testClip('a', 0, 4), testClip('b', 0, 4));
    await player.play();
    player.destroy();
    expect(videos.every((video) => video.paused && video.src === '')).toBe(true);
    expect(frames.size).toBe(0);
  });
});
