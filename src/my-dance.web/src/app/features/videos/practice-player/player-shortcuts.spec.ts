import type { Mock } from 'vitest';

import { PlayerCommands, handlePlayerShortcut } from './player-shortcuts';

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
