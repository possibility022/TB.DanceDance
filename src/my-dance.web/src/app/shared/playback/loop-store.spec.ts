import { TestBed } from '@angular/core/testing';

import { LoopStore, MAX_REMEMBERED_VIDEOS, SavedSettings } from './loop-store';

const KEY = 'practicePlayer.settings.v1';
const LOOP: SavedSettings = { range: { start: 4, end: 9.5 }, enabled: true, pauseSeconds: 3, rate: 0.75, muted: true };

describe('LoopStore', () => {
  let store: LoopStore;

  beforeEach(() => {
    localStorage.clear();
    store = TestBed.inject(LoopStore);
  });
  afterEach(() => vi.restoreAllMocks());

  it('knows nothing about a recording it has not seen', () => {
    expect(store.get('a')).toBeNull();
  });

  it('gives back what was saved, per recording', () => {
    store.save('a', LOOP);
    store.save('b', { ...LOOP, enabled: false });
    expect(store.get('a')).toEqual(LOOP);
    expect(store.get('b')?.enabled).toBe(false);
  });

  it('forgets one recording only', () => {
    store.save('a', LOOP);
    store.save('b', LOOP);
    store.forget('a');
    expect(store.get('a')).toBeNull();
    expect(store.get('b')).not.toBeNull();
  });

  it('keeps the newest recordings only', () => {
    let now = 1000;
    vi.spyOn(Date, 'now').mockImplementation(() => now++);
    for (let i = 0; i < MAX_REMEMBERED_VIDEOS + 1; i++) store.save(`v${i}`, LOOP);
    expect(store.get('v0')).toBeNull();
    expect(store.get('v1')).not.toBeNull();
    expect(store.get(`v${MAX_REMEMBERED_VIDEOS}`)).not.toBeNull();
  });

  it.each(['not json', '[]', 'null', '"x"'])('ignores unusable storage: %s', (text) => {
    localStorage.setItem(KEY, text);
    expect(store.get('a')).toBeNull();
    store.save('a', LOOP);
    expect(store.get('a')).toEqual(LOOP);
  });

  it('ignores an entry that is not a loop, and clamps a pause that is too long', () => {
    const entry = { start: 1, end: 5, enabled: true, pause: 99, rate: 9, muted: false, at: 1 };
    localStorage.setItem(
      KEY,
      JSON.stringify({
        ok: entry,
        reversed: { ...entry, start: 5, end: 1 },
        text: { ...entry, start: '1' },
        noFlag: { ...entry, enabled: 1 },
      }),
    );
    expect(store.get('ok')?.pauseSeconds).toBe(10);
    expect(store.get('ok')?.rate).toBe(2);
    expect(store.get('reversed')).toBeNull();
    expect(store.get('text')).toBeNull();
    expect(store.get('noFlag')).toBeNull();
  });

  it('does not throw when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(store.get('a')).toBeNull();
    expect(() => store.save('a', LOOP)).not.toThrow();
    expect(() => store.forget('a')).not.toThrow();
  });
});
