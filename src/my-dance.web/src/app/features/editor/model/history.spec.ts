import { createProject, renameProject } from './edits';
import { HISTORY_LIMIT, ProjectHistory } from './history';

describe('ProjectHistory', () => {
  const start = createProject('p', 'start');
  const named = (name: string) => renameProject(start, name);
  let history: ProjectHistory;

  const name = () => history.project().name;
  const undoAll = () => {
    const names: string[] = [];
    while (history.canUndo()) {
      history.undo();
      names.push(name());
    }
    return names;
  };

  beforeEach(() => {
    history = new ProjectHistory(start);
  });

  it('starts with nothing to undo or redo', () => {
    expect(history.project()).toBe(start);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    history.undo();
    history.redo();
    expect(history.project()).toBe(start);
  });

  it('undoes and redoes in order', () => {
    history.apply(named('a'));
    history.apply(named('b'));
    history.undo();
    expect(name()).toBe('a');
    history.undo();
    expect(history.project()).toBe(start);
    expect(history.canUndo()).toBe(false);
    history.redo();
    expect(name()).toBe('a');
    history.redo();
    expect(name()).toBe('b');
    expect(history.canRedo()).toBe(false);
  });

  it('clears redo on a new change, but not when nothing changed', () => {
    history.apply(named('a'));
    history.undo();
    history.apply(history.project());
    expect(history.canRedo()).toBe(true);
    expect(history.canUndo()).toBe(false);
    history.apply(named('b'));
    expect(history.canRedo()).toBe(false);
  });

  it('makes one step of consecutive changes in a group', () => {
    history.apply(named('before'));
    for (const step of ['1', '2', '3']) history.apply(named(step), { group: 'trim' });
    expect(name()).toBe('3');
    expect(undoAll()).toEqual(['before', 'start']);
    history.redo();
    history.redo();
    expect(name()).toBe('3');
  });

  it('starts a new step for another group, no group, and after endGroup', () => {
    history.apply(named('a'), { group: 'x' });
    history.apply(named('b'), { group: 'y' });
    history.apply(named('c'));
    history.apply(named('d'), { group: 'y' });
    history.endGroup();
    history.apply(named('e'), { group: 'y' });
    expect(undoAll()).toEqual(['d', 'c', 'b', 'a', 'start']);
  });

  it('cancels an open group without a trace', () => {
    history.apply(named('a'));
    history.apply(named('b'));
    history.undo();
    for (const step of ['1', '2']) history.apply(named(step), { group: 'trim' });
    history.cancelGroup();
    expect(name()).toBe('a');
    history.redo();
    expect(name()).toBe('b');
    expect(history.canRedo()).toBe(false);
    expect(undoAll()).toEqual(['a', 'start']);
  });

  it('cancels nothing when no group is open', () => {
    history.apply(named('a'), { group: 'x' });
    history.endGroup();
    history.cancelGroup();
    history.apply(named('b'));
    history.cancelGroup();
    expect(undoAll()).toEqual(['a', 'start']);
  });

  it('does not continue a group after undo or redo', () => {
    history.apply(named('a'), { group: 'x' });
    history.undo();
    history.apply(named('b'), { group: 'x' });
    expect(undoAll()).toEqual(['start']);

    history.redo();
    history.apply(named('c'), { group: 'x' });
    expect(undoAll()).toEqual(['b', 'start']);
  });

  it('forgets the oldest steps over the limit', () => {
    for (let i = 1; i <= HISTORY_LIMIT + 5; i++) history.apply(named(`${i}`));
    const names = undoAll();
    expect(names).toHaveLength(HISTORY_LIMIT);
    expect(names.at(-1)).toBe('5');
  });

  it('resets to another project', () => {
    history.apply(named('a'), { group: 'x' });
    history.apply(named('b'));
    history.undo();
    const other = createProject('q', 'other');
    history.reset(other);
    expect(history.project()).toBe(other);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  });
});
