import type { Mock } from 'vitest';

import { PlayerCommands, SHORTCUT_LIST, handlePlayerShortcut } from './player-shortcuts';

type FakeCommands = { [K in keyof PlayerCommands]: Mock<PlayerCommands[K]> };

function fakeCommands(): FakeCommands {
  return {
    optionsOpen: vi.fn(() => true),
    togglePlay: vi.fn(),
    stepFrames: vi.fn(),
    stepSeconds: vi.fn(),
    toStart: vi.fn(),
    toEnd: vi.fn(),
    slower: vi.fn(),
    faster: vi.fn(),
    normalSpeed: vi.fn(),
    markLoopStart: vi.fn(),
    markLoopEnd: vi.fn(),
    toggleLoop: vi.fn(),
    toggleMute: vi.fn(),
    toggleFullscreen: vi.fn(),
  };
}

describe('handlePlayerShortcut', () => {
  let commands: FakeCommands;

  beforeEach(() => {
    commands = fakeCommands();
  });
  afterEach(() => document.body.replaceChildren());

  /** Presses a key on an element made from `html`, or on the page itself. */
  const press = (key: string, options: KeyboardEventInit = {}, html = ''): boolean => {
    document.body.innerHTML = html;
    const target = document.body.querySelector('[data-target]') ?? document.body;
    let used = false;
    target.addEventListener(
      'keydown',
      (e) => (used = handlePlayerShortcut(e as KeyboardEvent, commands)),
      { once: true },
    );
    target.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true, ...options }));
    return used;
  };

  it.each([
    [' ', 'togglePlay'],
    ['k', 'togglePlay'],
    ['Home', 'toStart'],
    ['End', 'toEnd'],
    ['-', 'slower'],
    ['+', 'faster'],
    ['=', 'faster'],
    ['r', 'normalSpeed'],
    ['[', 'markLoopStart'],
    [']', 'markLoopEnd'],
    ['l', 'toggleLoop'],
    ['L', 'toggleLoop'],
    ['m', 'toggleMute'],
    ['f', 'toggleFullscreen'],
  ] as const)('%s runs %s', (key, command) => {
    expect(press(key)).toBe(true);
    expect(commands[command]).toHaveBeenCalledTimes(1);
  });

  it('steps frames with the arrows and seconds with Shift', () => {
    press('ArrowLeft');
    expect(commands.stepFrames).toHaveBeenCalledWith(-1);
    press('ArrowRight', { shiftKey: true });
    expect(commands.stepSeconds).toHaveBeenCalledWith(1);
  });

  it('leaves other keys and the browser shortcuts alone', () => {
    expect(press('x')).toBe(false);
    expect(press('f', { ctrlKey: true })).toBe(false);
    expect(press('l', { altKey: true })).toBe(false);
    expect(commands.toggleFullscreen).not.toHaveBeenCalled();
  });

  describe('with the options closed', () => {
    beforeEach(() => commands.optionsOpen.mockReturnValue(false));

    it.each([
      ['-', 'slower'],
      ['_', 'slower'],
      ['+', 'faster'],
      ['=', 'faster'],
      ['r', 'normalSpeed'],
      ['R', 'normalSpeed'],
    ] as const)('%s does not run %s and is left to the browser', (key, command) => {
      document.body.innerHTML = '';
      const event = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true });
      const used = handlePlayerShortcut(event, commands);
      expect(used).toBe(false);
      expect(event.defaultPrevented).toBe(false);
      expect(commands[command]).not.toHaveBeenCalled();
    });

    it.each([
      [' ', 'togglePlay'],
      ['k', 'togglePlay'],
      ['Home', 'toStart'],
      ['End', 'toEnd'],
      ['m', 'toggleMute'],
      ['f', 'toggleFullscreen'],
      ['[', 'markLoopStart'],
      [']', 'markLoopEnd'],
      ['l', 'toggleLoop'],
      ['L', 'toggleLoop'],
    ] as const)('%s still runs %s', (key, command) => {
      expect(press(key)).toBe(true);
      expect(commands[command]).toHaveBeenCalledTimes(1);
    });

    it('still steps frames and seconds', () => {
      expect(press('ArrowLeft')).toBe(true);
      expect(press('ArrowRight', { shiftKey: true })).toBe(true);
      expect(commands.stepFrames).toHaveBeenCalledWith(-1);
      expect(commands.stepSeconds).toHaveBeenCalledWith(1);
    });

    it('asks again at every key, so opening the options takes effect at once', () => {
      expect(press('r')).toBe(false);
      commands.optionsOpen.mockReturnValue(true);
      expect(press('r')).toBe(true);
      expect(commands.normalSpeed).toHaveBeenCalledTimes(1);
    });

    it('does not run a held key that needs the options', () => {
      expect(press('-', { repeat: true })).toBe(false);
      expect(commands.slower).not.toHaveBeenCalled();
    });
  });

  describe('with the options open', () => {
    it('repeats Slower and Faster while held, but not the others', () => {
      press('-', { repeat: true });
      press('+', { repeat: true });
      press('l', { repeat: true });
      press('r', { repeat: true });
      expect(commands.slower).toHaveBeenCalledTimes(1);
      expect(commands.faster).toHaveBeenCalledTimes(1);
      expect(commands.toggleLoop).not.toHaveBeenCalled();
      expect(commands.normalSpeed).not.toHaveBeenCalled();
    });
  });

  describe('SHORTCUT_LIST', () => {
    const flagged = () => SHORTCUT_LIST.filter((item) => item.optionsOnly).map((item) => item.text);

    it('marks only the speed shortcuts as working only in the options', () => {
      expect(flagged()).toEqual(['Slower or faster', 'Normal speed']);
    });

    it('does not mark the others', () => {
      const others = SHORTCUT_LIST.filter((item) => !item.optionsOnly).map((item) => item.text);
      expect(others).toEqual([
        'Play or pause',
        'One frame back or forward',
        'One second back or forward',
        'Go to the start or the end',
        'Loop from here',
        'Loop up to here',
        'Loop on or off',
        'Sound on or off',
        'Full screen',
        'Close the options / this list',
      ]);
    });
  });

  it('leaves typing to text fields', () => {
    expect(press('m', {}, '<input data-target type="text">')).toBe(false);
    expect(press(' ', {}, '<textarea data-target></textarea>')).toBe(false);
    expect(commands.toggleMute).not.toHaveBeenCalled();
  });

  it('leaves the arrows to a slider and Space to a button', () => {
    expect(press('ArrowLeft', {}, '<input data-target type="range">')).toBe(false);
    expect(press(' ', {}, '<button data-target>Go</button>')).toBe(false);
    expect(press('m', {}, '<button data-target>Go</button>')).toBe(true);
  });

  it('repeats steps while a key is held, but not Play', () => {
    press('ArrowRight', { repeat: true });
    press(' ', { repeat: true });
    expect(commands.stepFrames).toHaveBeenCalled();
    expect(commands.togglePlay).not.toHaveBeenCalled();
  });

  it('does nothing when something else already used the key', () => {
    document.body.innerHTML = '<div data-target></div>';
    const target = document.body.querySelector('[data-target]')!;
    target.addEventListener('keydown', (e) => e.preventDefault());
    let used = true;
    document.body.addEventListener(
      'keydown',
      (e) => (used = handlePlayerShortcut(e as KeyboardEvent, commands)),
      { once: true },
    );
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }),
    );
    expect(used).toBe(false);
  });
});
