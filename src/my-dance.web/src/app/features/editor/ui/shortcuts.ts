import { EditorSession } from './editor-session';

const IS_MAC = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');
const MOD = IS_MAC ? '⌘' : 'Ctrl';

/** Shown in tooltips and in the help dialog. */
export const SHORTCUTS = {
  play: 'Space',
  frame: '← →',
  second: 'Shift + ← →',
  ends: 'Home, End',
  split: 'S',
  delete: 'Delete',
  duplicate: `${MOD} + D`,
  undo: `${MOD} + Z`,
  redo: `${MOD} + Shift + Z`,
  help: '?',
} as const;

/** FR-062. Returns true when the key was used. */
export function handleShortcut(event: KeyboardEvent, session: EditorSession): boolean {
  const drag = session.activeDrag();
  if (drag) {
    if (event.key === 'Escape') drag.cancel();
    // Deleting the clip that is being dragged would not end well.
    return true;
  }
  if (session.dialog() || event.defaultPrevented || event.isComposing || event.altKey) return false;
  if (isUsedByFocusedElement(event)) return false;

  const command = findCommand(event);
  if (!command) return false;
  if (!event.repeat || command.repeats) command.run(session);
  return true;
}

interface Command {
  readonly run: (session: EditorSession) => void;
  readonly repeats?: boolean;
}

function findCommand(event: KeyboardEvent): Command | null {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (event.ctrlKey || event.metaKey) {
    if (key === 'z') {
      return event.shiftKey
        ? { run: (s) => s.redo(), repeats: true }
        : { run: (s) => s.undo(), repeats: true };
    }
    if (key === 'y' && !event.shiftKey) return { run: (s) => s.redo(), repeats: true };
    if (key === 'd' && !event.shiftKey) return { run: (s) => s.duplicate() };
    return null;
  }
  switch (key) {
    case ' ':
      return { run: (s) => s.togglePlay() };
    case 'ArrowLeft':
    case 'ArrowRight': {
      const direction = key === 'ArrowLeft' ? -1 : 1;
      return {
        run: (s) => (event.shiftKey ? s.stepBy(direction) : s.stepFrames(direction)),
        repeats: true,
      };
    }
    case 'Home':
      return { run: (s) => s.seek(0) };
    case 'End':
      return { run: (s) => s.seek(s.duration()) };
    case 's':
      return { run: (s) => s.split() };
    case 'Delete':
    case 'Backspace':
      return { run: (s) => s.deleteSelected() };
    case '?':
      return { run: (s) => s.openDialog('help') };
    default:
      return null;
  }
}

const VALUE_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];

function isUsedByFocusedElement({ target, key }: KeyboardEvent): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.matches('textarea, select')) return true;
  if (target instanceof HTMLInputElement) {
    if (target.type === 'range') return VALUE_KEYS.includes(key);
    if (target.type === 'radio') return key === ' ' || VALUE_KEYS.includes(key);
    return target.type === 'checkbox' ? key === ' ' : true;
  }
  return key === ' ' && target.closest('button, a[href], summary') !== null;
}
