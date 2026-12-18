import { TestBed } from '@angular/core/testing';

import { LoopStore, MAX_REMEMBERED_VIDEOS, SavedSettings } from './loop-store';

const KEY = 'practicePlayer.settings.v1';
const LOOP: SavedSettings = {
  range: { start: 4, end: 9.5 },
  enabled: true,
  pauseSeconds: 3,
  rate: 0.75,
  muted: true,
};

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

  it('keeps a part of 0.1 s that rounding makes a hair shorter', () => {
    store.save('a', { ...LOOP, range: { start: 7.9, end: 8 } });
    expect(store.get('a')?.range).toEqual({ start: 7.9, end: 8 });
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

  it('keeps a recording without a chosen part, with its speed and sound', () => {
    const noRange: SavedSettings = {
      range: null,
      enabled: false,
      pauseSeconds: 0,
      rate: 1.25,
      muted: true,
    };
    store.save('a', noRange);
    expect(store.get('a')).toEqual(noRange);
    expect(JSON.parse(localStorage.getItem(KEY)!)['a']).toMatchObject({ start: null, end: null });
  });

  it('keeps the speed and the sound apart from the loop', () => {
    store.save('a', { ...LOOP, rate: 0.5, muted: false });
    expect(store.get('a')).toMatchObject({ rate: 0.5, muted: false });
    store.save('a', { ...LOOP, rate: 1.75, muted: true });
    expect(store.get('a')).toMatchObject({ rate: 1.75, muted: true });
  });

  it('replaces what was saved before for the same recording', () => {
    store.save('a', LOOP);
    store.save('a', { ...LOOP, enabled: false, range: null });
    expect(store.get('a')).toMatchObject({ enabled: false, range: null });
    expect(Object.keys(JSON.parse(localStorage.getItem(KEY)!))).toEqual(['a']);
  });

  it('clamps the speed and the pause when saving', () => {
    store.save('fast', { ...LOOP, rate: 9, pauseSeconds: 99 });
    store.save('slow', { ...LOOP, rate: 0.01, pauseSeconds: -3 });
    store.save('odd', { ...LOOP, rate: NaN, pauseSeconds: NaN });
    expect(store.get('fast')).toMatchObject({ rate: 2, pauseSeconds: 10 });
    expect(store.get('slow')).toMatchObject({ rate: 0.25, pauseSeconds: 0 });
    expect(store.get('odd')).toMatchObject({ rate: 1, pauseSeconds: 0 });
  });

  it('clamps a speed that is out of range in the storage, and takes 1 for a bad one', () => {
    const entry = {
      start: null,
      end: null,
      enabled: false,
      pause: 0,
      rate: 0.1,
      muted: false,
      at: 1,
    };
    localStorage.setItem(KEY, JSON.stringify({ slow: entry, fast: { ...entry, rate: 50 } }));
    expect(store.get('slow')?.rate).toBe(0.25);
    expect(store.get('fast')?.rate).toBe(2);
  });

  it('writes the part as numbers or as null, never half of it', () => {
    const entry = {
      start: null,
      end: null,
      enabled: false,
      pause: 0,
      rate: 1,
      muted: false,
      at: 1,
    };
    localStorage.setItem(
      KEY,
      JSON.stringify({
        none: entry,
        halfStart: { ...entry, start: 1 },
        halfEnd: { ...entry, end: 4 },
        negative: { ...entry, start: -1, end: 4 },
        tiny: { ...entry, start: 1, end: 1.05 },
        infinite: { ...entry, start: 1, end: null },
        noRate: { ...entry, rate: undefined },
        textMuted: { ...entry, muted: 'no' },
        noTime: { ...entry, at: undefined },
        notObject: 5,
      }),
    );
    expect(store.get('none')).toMatchObject({ range: null });
    for (const id of [
      'halfStart',
      'halfEnd',
      'negative',
      'tiny',
      'infinite',
      'noRate',
      'textMuted',
      'noTime',
      'notObject',
    ]) {
      expect(store.get(id), id).toBeNull();
    }
  });

  it('keeps what is valid when another entry in the storage is damaged', () => {
    store.save('a', LOOP);
    const all = JSON.parse(localStorage.getItem(KEY)!);
    all['broken'] = 'nope';
    localStorage.setItem(KEY, JSON.stringify(all));
    store.save('b', LOOP);
    expect(store.get('a')).toEqual(LOOP);
    expect(store.get('b')).toEqual(LOOP);
    expect(JSON.parse(localStorage.getItem(KEY)!)['broken']).toBeUndefined();
  });

  it('counts a recording that is saved again as the newest', () => {
    let now = 1000;
    vi.spyOn(Date, 'now').mockImplementation(() => now++);
    for (let i = 0; i < MAX_REMEMBERED_VIDEOS; i++) store.save(`v${i}`, LOOP);
    store.save('v0', { ...LOOP, muted: false });
    store.save('new', LOOP);
    expect(store.get('v0')).not.toBeNull();
    expect(store.get('v1')).toBeNull();
    expect(store.get('new')).not.toBeNull();
    expect(Object.keys(JSON.parse(localStorage.getItem(KEY)!))).toHaveLength(MAX_REMEMBERED_VIDEOS);
  });

  it('forgets a recording it does not know without touching the storage', () => {
    store.save('a', LOOP);
    const write = vi.spyOn(Storage.prototype, 'setItem');
    store.forget('unknown');
    expect(write).not.toHaveBeenCalled();
    expect(store.get('a')).toEqual(LOOP);
  });

  it('does not mistake the name of an object property for a recording', () => {
    expect(store.get('constructor')).toBeNull();
    expect(store.get('toString')).toBeNull();
    expect(store.get('__proto__')).toBeNull();
    expect(() => store.forget('constructor')).not.toThrow();
  });

  it.each(['__proto__', 'constructor', 'toString'])('remembers a recording called %s', (id) => {
    store.save(id, LOOP);
    store.save('other', { ...LOOP, rate: 1 });
    expect(store.get(id)).toEqual(LOOP);
    store.forget(id);
    expect(store.get(id)).toBeNull();
    expect(store.get('other')).not.toBeNull();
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
