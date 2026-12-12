import { EditorSession } from './editor-session';
import { FocusKind, focusKind, handleShortcut, isLeftToFocused } from './shortcuts';
import { openSession, projectWith } from './testing/editor-fixture';

describe('handleShortcut', () => {
  let session: EditorSession;

  beforeEach(() => {
    session = openSession(projectWith({}, {}, {})).session;
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  /** Presses a key on an element made from `html`, or on the page itself. */
  const press = (key: string, options: KeyboardEventInit = {}, html = ''): boolean => {
    document.body.innerHTML = html;
    const target = document.body.querySelector('[data-target]') ?? document.body;
    let used = false;
    target.addEventListener(
      'keydown',
      (e) => (used = handleShortcut(e as KeyboardEvent, session)),
      {
        once: true,
      },
    );
    target.dispatchEvent(new KeyboardEvent('keydown', { key, ...options }));
    return used;
  };

  it('plays, steps and jumps', () => {
    press(' ');
    expect(session.player.playing()).toBe(true);
    press('ArrowRight');
    expect(session.player.time()).toBeCloseTo(1 / 30);
    press('ArrowRight', { shiftKey: true });
    expect(session.player.time()).toBeCloseTo(1 + 1 / 30);
    press('End');
    expect(session.player.time()).toBe(30);
    press('Home');
    expect(session.player.time()).toBe(0);
  });

  it('edits, undoes and redoes', () => {
    session.seek(5);
    press('S');
    expect(session.project().clips).toHaveLength(4);
    press('d', { ctrlKey: true });
    expect(session.project().clips).toHaveLength(5);
    press('Delete');
    expect(session.project().clips).toHaveLength(4);
    press('z', { metaKey: true });
    expect(session.project().clips).toHaveLength(5);
    press('Z', { ctrlKey: true, shiftKey: true });
    expect(session.project().clips).toHaveLength(4);
    press('z', { ctrlKey: true });
    press('y', { ctrlKey: true });
    expect(session.project().clips).toHaveLength(4);
  });

  it('opens the help, and is silent while a dialog is open', () => {
    expect(press('?', { shiftKey: true })).toBe(true);
    expect(session.dialog()).toBe('help');
    expect(press('Delete')).toBe(false);
    expect(session.project().clips).toHaveLength(3);
  });

  // Element × key: does the focused element keep the key (true) or does the editor act (false)?
  it.each<[FocusKind, string, boolean, boolean]>([
    ['text', 's', false, true],
    ['text', 'Delete', false, true],
    ['text', 'ArrowLeft', false, true],
    ['text', ' ', false, true],
    ['text', 'z', true, true],
    ['control', 'Delete', false, true],
    ['control', 'Backspace', false, true],
    ['control', 's', false, true],
    ['control', ' ', false, true],
    ['control', 'ArrowRight', false, true],
    ['control', 'Home', false, true],
    ['control', '?', false, true],
    ['control', 'z', true, false],
    ['control', 'd', true, false],
    ['button', ' ', false, true],
    ['button', 'Enter', false, true],
    ['button', 's', false, false],
    ['button', 'Delete', false, false],
    ['button', 'ArrowRight', false, false],
    ['button', 'z', true, false],
    ['other', ' ', false, false],
    ['other', 'Delete', false, false],
    ['other', 'z', true, false],
  ])('in %s, "%s" (Ctrl/Cmd: %s) stays there: %s', (kind, key, mod, kept) => {
    expect(isLeftToFocused(kind, key, mod)).toBe(kept);
  });

  it.each<[string, FocusKind]>([
    ['<input data-target>', 'text'],
    ['<input type="number" data-target>', 'text'],
    ['<input type="search" data-target>', 'text'],
    ['<textarea data-target></textarea>', 'text'],
    ['<input type="checkbox" data-target>', 'control'],
    ['<input type="checkbox" role="switch" data-target>', 'control'],
    ['<input type="radio" data-target>', 'control'],
    ['<input type="range" data-target>', 'control'],
    ['<select data-target><option>A</option></select>', 'control'],
    ['<button data-target>Split</button>', 'button'],
    ['<input type="submit" data-target>', 'button'],
    ['<button><span data-target>Clip 1</span></button>', 'button'],
    ['<a href="/" data-target>Edits</a>', 'button'],
    ['<details><summary data-target>Sound</summary></details>', 'button'],
    ['<div role="slider" tabindex="0" data-target></div>', 'other'],
  ])('sees %s as %s', (html, kind) => {
    document.body.innerHTML = html;
    expect(focusKind(document.body.querySelector('[data-target]'))).toBe(kind);
  });

  it.each([
    ['Delete', '<input type="checkbox" role="switch" data-target>'],
    ['Backspace', '<input type="range" data-target>'],
    ['s', '<input type="radio" data-target>'],
    [' ', '<input type="range" data-target>'],
    [' ', '<button data-target>Split</button>'],
  ])('leaves "%s" to %s', (key, html) => {
    expect(press(key, {}, html)).toBe(false);
    expect(session.project().clips).toHaveLength(3);
  });

  it.each([
    ['s', '<button data-target>Split</button>'],
    ['Delete', '<button data-target>Clip 1</button>'],
    ['ArrowRight', '<button data-target>Clip 1</button>'],
  ])('uses "%s" on %s', (key, html) => {
    expect(press(key, {}, html)).toBe(true);
  });

  it('keeps undo working in a switch, but not in a text field', () => {
    session.deleteSelected();
    expect(press('z', { ctrlKey: true }, '<input type="checkbox" data-target>')).toBe(true);
    expect(session.project().clips).toHaveLength(3);
    session.deleteSelected();
    expect(press('z', { ctrlKey: true }, '<input data-target>')).toBe(false);
    expect(session.project().clips).toHaveLength(2);
  });

  it('does not repeat what a held key should do once', () => {
    press('Delete', { repeat: true });
    expect(session.project().clips).toHaveLength(3);
  });

  it('only cancels during a drag, and lets other keys through', () => {
    const cancel = vi.fn();
    session.activeDrag.set({ cancel });
    expect(press('Delete')).toBe(true);
    expect(press('z', { ctrlKey: true })).toBe(true);
    expect(session.project().clips).toHaveLength(3);
    expect(cancel).not.toHaveBeenCalled();
    expect(press('Tab')).toBe(false);
    expect(press('s', { ctrlKey: true })).toBe(false);
    expect(press('Escape')).toBe(true);
    expect(cancel).toHaveBeenCalled();
  });

  it('ignores other combinations', () => {
    expect(press('s', { ctrlKey: true })).toBe(false);
    expect(press('ArrowLeft', { altKey: true })).toBe(false);
    expect(press('x')).toBe(false);
  });
});
