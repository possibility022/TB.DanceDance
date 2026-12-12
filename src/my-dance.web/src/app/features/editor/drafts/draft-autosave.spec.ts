import {
  EnvironmentInjector,
  WritableSignal,
  createEnvironmentInjector,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { createProject, renameProject } from '../model/edits';
import { EditorProject } from '../model/project';
import { DraftAutosave } from './draft-autosave';
import { DraftError } from './draft-database';
import { DraftStore } from './draft-store';

describe('DraftAutosave', () => {
  const loaded = createProject('p', 'loaded');
  let project: WritableSignal<EditorProject>;
  let save: ReturnType<
    typeof vi.fn<(project: EditorProject, options?: { create?: boolean }) => Promise<void>>
  >;
  let injector: EnvironmentInjector;
  let autosave: DraftAutosave;

  const change = (name: string) => {
    project.set(renameProject(loaded, name));
    TestBed.tick();
  };
  const savedNames = () => save.mock.calls.map(([p]) => p.name);
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  /** Makes the next save wait until it is finished by hand. */
  function holdNextSave(): { finish: () => void; fail: (error: unknown) => void } {
    let finish!: () => void;
    let fail!: (error: unknown) => void;
    save.mockImplementationOnce(
      () =>
        new Promise<void>((resolve, reject) => {
          finish = resolve;
          fail = reject;
        }),
    );
    return { finish: () => finish(), fail: (error) => fail(error) };
  }

  function setVisibility(state: DocumentVisibilityState): void {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  }

  beforeEach(() => {
    vi.useFakeTimers();
    save = vi.fn<(project: EditorProject, options?: { create?: boolean }) => Promise<void>>(
      async () => undefined,
    );
    TestBed.configureTestingModule({
      providers: [{ provide: DraftStore, useValue: { save } }],
    });
    injector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    project = signal(loaded);
    autosave = new DraftAutosave(project, injector);
    TestBed.tick();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not save a draft that was only opened', async () => {
    await wait(10_000);
    await autosave.flush();
    setVisibility('hidden');
    await wait(0);
    expect(save).not.toHaveBeenCalled();
    expect(autosave.status()).toBe('saved');
  });

  it('saves within a second of the last change', async () => {
    change('a');
    expect(autosave.status()).toBe('unsaved');
    await wait(500);
    change('b');
    expect(save).not.toHaveBeenCalled();
    await wait(1000);
    expect(savedNames()).toEqual(['b']);
    expect(autosave.status()).toBe('saved');
  });

  it('saves within two seconds while changes keep coming', async () => {
    for (let i = 0; i < 20; i++) {
      change(`${i}`);
      await wait(100);
    }
    expect(save).toHaveBeenCalledTimes(1);
    await wait(2000);
    expect(savedNames().at(-1)).toBe('19');
  });

  it('does not save when undo brings back the saved version', async () => {
    change('a');
    project.set(loaded);
    TestBed.tick();
    expect(autosave.status()).toBe('saved');
    await wait(5000);
    expect(save).not.toHaveBeenCalled();
  });

  it('never runs two saves at once, and ends with the newest', async () => {
    const first = holdNextSave();
    change('a');
    await wait(1000);
    expect(autosave.status()).toBe('saving');
    change('b');
    await wait(5000);
    change('c');
    await wait(5000);
    expect(savedNames()).toEqual(['a']);
    first.finish();
    await wait(0);
    expect(savedNames()).toEqual(['a', 'c']);
    expect(autosave.status()).toBe('saved');
  });

  it('saves again when undo happens during a save', async () => {
    const first = holdNextSave();
    change('a');
    await wait(1000);
    project.set(loaded);
    TestBed.tick();
    first.finish();
    await wait(1000);
    expect(savedNames()).toEqual(['a', 'loaded']);
  });

  it('flush saves at once, even before the change was noticed', async () => {
    project.set(renameProject(loaded, 'a'));
    expect(await autosave.flush()).toBe(true);
    expect(savedNames()).toEqual(['a']);
    await wait(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('reports why a save failed and recovers with the next one', async () => {
    save.mockRejectedValueOnce(new DraftError('full'));
    change('a');
    await wait(1000);
    expect(autosave.status()).toBe('failed');
    expect(autosave.failure()).toBe('full');

    change('b');
    expect(autosave.status()).toBe('failed');
    await wait(1000);
    expect(autosave.status()).toBe('saved');
    expect(autosave.failure()).toBeNull();
    expect(savedNames()).toEqual(['a', 'b']);
  });

  it('flush tries a failed save again', async () => {
    save.mockRejectedValueOnce(new Error('odd')).mockRejectedValueOnce(new DraftError('full'));
    change('a');
    await wait(1000);
    expect(autosave.failure()).toBe('unavailable');
    expect(await autosave.flush()).toBe(false);
    expect(autosave.failure()).toBe('full');
    expect(await autosave.flush()).toBe(true);
    expect(autosave.status()).toBe('saved');
  });

  it('keeps a draft deleted elsewhere only when asked to', async () => {
    save.mockRejectedValue(new DraftError('deleted'));
    change('a');
    await wait(1000);
    expect(autosave.failure()).toBe('deleted');
    expect(save).toHaveBeenLastCalledWith(project());

    save.mockResolvedValue(undefined);
    expect(await autosave.keep()).toBe(true);
    expect(save).toHaveBeenLastCalledWith(project(), { create: true });
    expect(autosave.status()).toBe('saved');
    change('b');
    await wait(1000);
    expect(save).toHaveBeenLastCalledWith(project());
  });

  it('can keep a deleted draft without a change since', async () => {
    expect(await autosave.keep()).toBe(true);
    expect(save).toHaveBeenCalledWith(loaded, { create: true });
  });

  it('saves when the tab is hidden, not when it is shown', async () => {
    change('a');
    setVisibility('visible');
    await wait(0);
    expect(save).not.toHaveBeenCalled();
    setVisibility('hidden');
    await wait(0);
    expect(savedNames()).toEqual(['a']);
  });

  it('saves once more when destroyed, and then stops', async () => {
    change('a');
    injector.destroy();
    await wait(0);
    expect(savedNames()).toEqual(['a']);
    project.set(renameProject(loaded, 'b'));
    setVisibility('hidden');
    await wait(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });
});
