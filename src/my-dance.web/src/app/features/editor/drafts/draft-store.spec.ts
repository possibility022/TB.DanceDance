import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AuthService } from '../../../core/auth/auth.service';
import { addClip, addSource, createClip, createProject, renameProject } from '../model/edits';
import { EditorProject, ProjectSource } from '../model/project';
import { DraftDatabase, DraftError, DraftRecord } from './draft-database';
import { DraftStore } from './draft-store';

const source: ProjectSource = {
  id: 'blob1',
  name: 'Waltz',
  recordedAt: null,
  duration: 10,
  width: 1920,
  height: 1080,
  hasAudio: true,
};

const draft = (id: string, name = `Edit ${id}`): EditorProject =>
  addClip(addSource(createProject(id, name), source), createClip('c', source));

/** Copies values in and out, as IndexedDB does. */
class FakeDatabase {
  readonly records = new Map<string, unknown>();
  reads = 0;
  listByUser = async (userId: string) =>
    [...this.records.values()].filter((r) => (r as DraftRecord).userId === userId);
  get = async (id: string) => {
    this.reads++;
    return structuredClone(this.records.get(id));
  };
  put = async (record: DraftRecord) => {
    this.records.set(record.id, structuredClone(record));
  };
  delete = async (id: string) => {
    this.records.delete(id);
  };
}

describe('DraftStore', () => {
  const userData = signal<unknown>(null);
  let database: FakeDatabase;
  let store: DraftStore;

  const reasonOf = (promise: Promise<unknown>) =>
    promise.then(
      () => 'no error',
      (error: unknown) => (error instanceof DraftError ? error.reason : 'other error'),
    );

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1000 });
    userData.set({ sub: 'ada' });
    database = new FakeDatabase();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { userData } },
        { provide: DraftDatabase, useValue: database },
      ],
    });
    store = TestBed.inject(DraftStore);
  });

  afterEach(() => vi.useRealTimers());

  it('saves and reads a draft back', async () => {
    await store.save(draft('a'));
    expect(await store.get('a')).toEqual(draft('a'));
    expect(await store.get('b')).toBeNull();
  });

  it('keeps the creation time and updates the change time', async () => {
    await store.save(draft('a'));
    vi.setSystemTime(2000);
    await store.save(renameProject(draft('a'), 'New name'));
    expect(database.records.get('a')).toEqual({
      id: 'a',
      userId: 'ada',
      project: renameProject(draft('a'), 'New name'),
      createdAt: 1000,
      updatedAt: 2000,
    });
  });

  it('lists summaries, newest first', async () => {
    await store.save(draft('a'));
    vi.setSystemTime(3000);
    await store.save(draft('b'));
    vi.setSystemTime(2000);
    await store.save(createProject('c', ''));
    expect(await store.list()).toEqual([
      { id: 'b', name: 'Edit b', clipCount: 1, duration: 10, updatedAt: 3000 },
      { id: 'c', name: '', clipCount: 0, duration: 0, updatedAt: 2000 },
      { id: 'a', name: 'Edit a', clipCount: 1, duration: 10, updatedAt: 1000 },
    ]);
  });

  it('skips damaged drafts', async () => {
    await store.save(draft('good'));
    const damaged: unknown[] = [
      { id: 'x1', userId: 'ada' },
      { id: 'x2', userId: 'ada', project: 'text' },
      { id: 'x3', userId: 'ada', project: { ...draft('x3'), version: 2 } },
      { id: 'x4', userId: 'ada', project: draft('other') },
    ];
    damaged.forEach((record, i) => database.records.set(`x${i + 1}`, record));
    expect((await store.list()).map((d) => d.id)).toEqual(['good']);
    expect(await store.get('x2')).toBeNull();
  });

  it('lists a draft without a change time last', async () => {
    await store.save(draft('a'));
    database.records.set('b', { id: 'b', userId: 'ada', project: draft('b') });
    expect((await store.list()).map((d) => d.id)).toEqual(['a', 'b']);
  });

  it('deletes a draft', async () => {
    await store.save(draft('a'));
    await store.delete('a');
    expect(await store.list()).toEqual([]);
  });

  it('does not store fields that do not belong in a draft', async () => {
    const leaky = { ...source, thumbnailUrl: 'https://blob/thumb?sig=secret' };
    await store.save(addSource(createProject('a', 'Edit'), leaky));
    expect(JSON.stringify(database.records.get('a'))).not.toContain('secret');
  });

  it('keeps drafts of different users apart', async () => {
    await store.save(draft('a'));
    userData.set({ sub: 'bob' });
    expect(await store.list()).toEqual([]);
    expect(await store.get('a')).toBeNull();
    await store.delete('a');
    expect(await reasonOf(store.save(draft('a', 'Taken over')))).toBe('signed-out');
    userData.set({ sub: 'ada' });
    expect(await store.get('a')).toEqual(draft('a'));
  });

  it('does not let another user overwrite a draft it has not seen yet', async () => {
    database.records.set('a', { id: 'a', userId: 'bob', project: draft('a') });
    expect(await reasonOf(store.save(draft('a', 'Taken over')))).toBe('signed-out');
    expect(database.records.get('a')).toMatchObject({ userId: 'bob' });
  });

  it.each([null, undefined, {}, { sub: '' }, { sub: 5 }])('needs a user, not %j', async (data) => {
    userData.set(data);
    expect(await reasonOf(store.list())).toBe('signed-out');
    expect(await reasonOf(store.get('a'))).toBe('signed-out');
    expect(await reasonOf(store.delete('a'))).toBe('signed-out');
    expect(await reasonOf(store.save(draft('a')))).toBe('signed-out');
  });

  it('still saves an open draft for its owner after the session expired', async () => {
    await store.save(draft('a'));
    userData.set(null);
    await store.save(draft('a', 'Last change'));
    expect(database.records.get('a')).toMatchObject({
      userId: 'ada',
      project: { name: 'Last change' },
    });
  });

  it('writes without reading first when the draft is known', async () => {
    await store.save(draft('a'));
    const reads = database.reads;
    await store.save(draft('a', 'Again'));
    expect(database.reads).toBe(reads);
  });

  it('passes storage errors on', async () => {
    database.put = () => Promise.reject(new DraftError('full'));
    expect(await reasonOf(store.save(draft('a')))).toBe('full');
  });
});

describe('DraftDatabase', () => {
  const reason = async (indexedDB: unknown) => {
    vi.stubGlobal('indexedDB', indexedDB);
    try {
      await new DraftDatabase().get('a');
      return 'no error';
    } catch (error) {
      return (error as DraftError).reason;
    } finally {
      vi.unstubAllGlobals();
    }
  };

  // The rest needs a real browser; jsdom has no IndexedDB.
  it('tells a full disk from missing storage', async () => {
    const failing = (name: string) => ({
      open: () => {
        throw new DOMException('no', name);
      },
    });
    expect(await reason(undefined)).toBe('unavailable');
    expect(await reason(failing('SecurityError'))).toBe('unavailable');
    expect(await reason(failing('QuotaExceededError'))).toBe('full');
  });
});
