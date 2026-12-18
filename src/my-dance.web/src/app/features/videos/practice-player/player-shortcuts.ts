import { FocusKind, focusKind, isLeftToFocused } from '../../../shared/keyboard/focus-kind';

/** What the keys can do. The player implements it. */
export interface PlayerCommands {
  /** Speed and loop keys work only while this is true. */
  optionsOpen(): boolean;
  togglePlay(): void;
  stepFrames(frames: number): void;
  stepSeconds(seconds: number): void;
  toStart(): void;
  toEnd(): void;
  slower(): void;
  faster(): void;
  normalSpeed(): void;
  markLoopStart(): void;
  markLoopEnd(): void;
  toggleLoop(): void;
  toggleMute(): void;
  toggleFullscreen(): void;
}

/** Shown in tooltips and in the list of shortcuts. The same keys as in the editor where they overlap. */
export const PLAYER_SHORTCUTS = {
  play: 'Space',
  frame: '← →',
  second: 'Shift + ← →',
  ends: 'Home, End',
  slower: '-',
  faster: '+',
  normal: 'R',
  loopStart: '[',
  loopEnd: ']',
  loop: 'L',
  mute: 'M',
  fullscreen: 'F',
} as const;

export const SHORTCUT_LIST: readonly {
  readonly text: string;
  readonly keys: string;
  /** Works only while the options are open. */
  readonly optionsOnly?: boolean;
}[] = [
  { text: 'Play or pause', keys: PLAYER_SHORTCUTS.play },
  { text: 'One frame back or forward', keys: PLAYER_SHORTCUTS.frame },
  { text: 'One second back or forward', keys: PLAYER_SHORTCUTS.second },
  { text: 'Go to the start or the end', keys: PLAYER_SHORTCUTS.ends },
  {
    text: 'Slower or faster',
    keys: `${PLAYER_SHORTCUTS.slower} ${PLAYER_SHORTCUTS.faster}`,
    optionsOnly: true,
  },
  { text: 'Normal speed', keys: PLAYER_SHORTCUTS.normal, optionsOnly: true },
  { text: 'Loop from here', keys: PLAYER_SHORTCUTS.loopStart, optionsOnly: true },
  { text: 'Loop up to here', keys: PLAYER_SHORTCUTS.loopEnd, optionsOnly: true },
  { text: 'Loop on or off', keys: PLAYER_SHORTCUTS.loop, optionsOnly: true },
  { text: 'Sound on or off', keys: PLAYER_SHORTCUTS.mute },
  { text: 'Full screen', keys: PLAYER_SHORTCUTS.fullscreen },
];

/**
 * Returns true when the key was used, so the caller can stop the browser from using it too.
 * `focused` says what has the focus; a control that hands its keys on can say `other`.
 */
export function handlePlayerShortcut(
  event: KeyboardEvent,
  commands: PlayerCommands,
  focused: FocusKind = focusKind(event.target),
): boolean {
  if (event.defaultPrevented || event.isComposing || event.altKey) return false;
  // Ctrl and Cmd shortcuts belong to the browser.
  if (event.ctrlKey || event.metaKey) return false;
  const command = findCommand(event);
  if (!command) return false;
  if (isLeftToFocused(focused, event.key, false)) return false;
  if (command.needsOptions && !commands.optionsOpen()) return false;
  if (!event.repeat || command.repeats) command.run(commands);
  return true;
}

interface Command {
  readonly run: (commands: PlayerCommands) => void;
  readonly repeats?: boolean;
  /** Speed and loop: only while the options are open. */
  readonly needsOptions?: boolean;
}

function findCommand(event: KeyboardEvent): Command | null {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  switch (key) {
    case ' ':
    case 'k':
      return { run: (c) => c.togglePlay() };
    case 'ArrowLeft':
    case 'ArrowRight': {
      const direction = key === 'ArrowLeft' ? -1 : 1;
      return {
        run: (c) => (event.shiftKey ? c.stepSeconds(direction) : c.stepFrames(direction)),
        repeats: true,
      };
    }
    case 'Home':
      return { run: (c) => c.toStart() };
    case 'End':
      return { run: (c) => c.toEnd() };
    case '-':
    case '_':
      return { run: (c) => c.slower(), repeats: true, needsOptions: true };
    case '+':
    case '=':
      return { run: (c) => c.faster(), repeats: true, needsOptions: true };
    case 'r':
      return { run: (c) => c.normalSpeed(), needsOptions: true };
    case '[':
      return { run: (c) => c.markLoopStart(), needsOptions: true };
    case ']':
      return { run: (c) => c.markLoopEnd(), needsOptions: true };
    case 'l':
      return { run: (c) => c.toggleLoop(), needsOptions: true };
    case 'm':
      return { run: (c) => c.toggleMute() };
    case 'f':
      return { run: (c) => c.toggleFullscreen() };
    default:
      return null;
  }
}
