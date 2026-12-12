import { describe, expect, it, vi } from 'vitest';
import { MediaDemuxer } from '../media/media-types';
import { SourceCache } from './source-cache';

function cacheFor(uses: Record<string, number>) {
  const opened: string[] = [];
  const cool = vi.fn<(id: string) => void>();
  const close = vi.fn<(id: string) => void>();
  const openSource = async (id: string) => {
    opened.push(id);
    return { container: 'webm' } as unknown as MediaDemuxer;
  };
  const deps = { openSource, cool, close };
  const cache = new SourceCache(deps, new AbortController().signal, new Map(Object.entries(uses)));
  return { cache, opened, cool, close };
}

describe('SourceCache', () => {
  it('opens each source once while any track still needs it, however many there are', async () => {
    // 10 clips from 5 sources, alternating; the sound track runs ahead of the picture.
    const clips = ['a', 'b', 'c', 'd', 'e', 'a', 'b', 'c', 'd', 'e'];
    const { cache, opened, close } = cacheFor({ a: 4, b: 4, c: 4, d: 4, e: 4 });
    for (let i = 0; i < clips.length + 3; i++) {
      if (i < clips.length) {
        await cache.use(clips[i]);
        cache.release(clips[i]);
      }
      if (i >= 3) {
        await cache.use(clips[i - 3]);
        cache.release(clips[i - 3]);
      }
    }
    expect(opened).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(close.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('shares one opening between tracks, and opens again only after the last use', async () => {
    const { cache, opened, close } = cacheFor({ a: 2 });
    const [first, second] = await Promise.all([cache.use('a'), cache.use('a')]);
    expect(first).toBe(second);
    cache.release('a');
    expect(close).not.toHaveBeenCalled();
    cache.release('a');
    expect(close).toHaveBeenCalledWith('a');
    expect(opened).toEqual(['a']);
  });

  it('lets the sources used longest ago drop their data', async () => {
    const { cache, cool } = cacheFor({ a: 2, b: 1, c: 1, d: 1 });
    for (const id of ['a', 'b', 'c']) await cache.use(id);
    expect(cool).not.toHaveBeenCalled();
    await cache.use('d');
    expect(cool.mock.calls.map(([id]) => id)).toEqual(['a']);
    await cache.use('a');
    expect(cool.mock.calls.map(([id]) => id)).toEqual(['a', 'b']);
  });
});
