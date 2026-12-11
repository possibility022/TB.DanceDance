import { of } from 'rxjs';

import { VideoInformation } from '../../../../core/api/api-models';
import { PAGE_SIZE, RecordingList } from './recording-list';

describe('RecordingList', () => {
  /** `owned` tells which of `total` recordings belong to the user. */
  const listOf = (total: number, owned: (index: number) => boolean) => {
    const fetch = vi.fn((page: number, size: number) => {
      const first = (page - 1) * size;
      const items = Array.from(
        { length: Math.min(size, total - first) },
        (_, i): VideoInformation => ({
          blobId: `b${first + i}`,
          converted: true,
          isOwner: owned(first + i),
        }),
      );
      return of({ items, totalCount: total });
    });
    return { list: new RecordingList(fetch), fetch };
  };

  it('reads one page at a time', async () => {
    const { list, fetch } = listOf(PAGE_SIZE + 10, () => true);
    await list.loadMore();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(list.items()).toHaveLength(PAGE_SIZE);
    expect(list.hasMore()).toBe(true);
    await list.loadMore();
    expect(list.items()).toHaveLength(PAGE_SIZE + 10);
    expect(list.hasMore()).toBe(false);
    await list.loadMore();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reads on until a page has something of the user', async () => {
    const { list, fetch } = listOf(PAGE_SIZE * 20, (i) => i === PAGE_SIZE * 7);
    await list.loadMore();
    expect(list.items().map((v) => v.blobId)).toEqual([`b${PAGE_SIZE * 7}`]);
    expect(fetch).toHaveBeenCalledTimes(8);
    expect(list.hasMore()).toBe(true);
    await list.loadMore();
    expect(fetch).toHaveBeenCalledTimes(20);
    expect(list.hasMore()).toBe(false);
  });

  it('can be stopped, and goes on from there', async () => {
    const { list, fetch } = listOf(PAGE_SIZE * 4, () => false);
    const loading = list.loadMore();
    list.stop();
    await loading;
    expect(fetch).toHaveBeenCalledTimes(1);
    expect([list.loading(), list.hasMore()]).toEqual([false, true]);
    await list.loadMore();
    expect(fetch.mock.calls.map(([page]) => page)).toEqual([1, 2, 3, 4]);
  });
});
