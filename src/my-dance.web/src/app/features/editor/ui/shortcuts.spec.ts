import { EditorSession } from './editor-session';
import { handleShortcut } from './shortcuts';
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

  it.each([
    ['s', '<input data-target>'],
    ['Delete', '<textarea data-target></textarea>'],
    ['ArrowLeft', '<input type="number" data-target>'],
    ['ArrowLeft', '<input type="range" data-target>'],
    ['Home', '<input type="range" data-target>'],
    ['ArrowRight', '<input type="radio" data-target>'],
    [' ', '<input type="checkbox" data-target>'],
    [' ', '<button data-target>Split</button>'],
    [' ', '<details><summary data-target>Sound</summary></details>'],
  ])('leaves "%s" to %s', (key, html) => {
    expect(press(key, {}, html)).toBe(false);
  });

  it.each([
    [' ', '<input type="range" data-target>'],
    ['s', '<button data-target>Split</button>'],
    ['Delete', '<button data-target>Clip 1</button>'],
    ['ArrowRight', '<button data-target>Clip 1</button>'],
  ])('uses "%s" on %s', (key, html) => {
    expect(press(key, {}, html)).toBe(true);
  });

  it('does not repeat what a held key should do once', () => {
    press('Delete', { repeat: true });
    expect(session.project().clips).toHaveLength(3);
  });

  it('only cancels during a drag', () => {
    const cancel = vi.fn();
    session.activeDrag.set({ cancel });
    press('Delete');
    expect(session.project().clips).toHaveLength(3);
    expect(cancel).not.toHaveBeenCalled();
    press('Escape');
    expect(cancel).toHaveBeenCalled();
  });

  it('ignores other combinations', () => {
    expect(press('s', { ctrlKey: true })).toBe(false);
    expect(press('ArrowLeft', { altKey: true })).toBe(false);
    expect(press('x')).toBe(false);
  });
});
