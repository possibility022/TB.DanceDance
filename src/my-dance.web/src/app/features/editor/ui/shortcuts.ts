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
    if (event.key === 'Escape') {
      drag.cancel();
      return true;
    }
    // Deleting the clip that is being dragged would not end well. Tab and the browser's keys still work.
    return findCommand(event) !== null;
  }
  if (session.dialog() || event.defaultPrevented || event.isComposing || event.altKey) return false;

  const command = findCommand(event);
  if (!command) return false;
  if (isLeftToFocused(focusKind(event.target), event.key, event.ctrlKey || event.metaKey)) {
    return false;
  }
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

/**
 * - `text`: typing goes there.
 * - `control`: a checkbox, switch, radio, range or select, which uses keys that are not obvious.
 * - `button`: buttons, links and summaries, which use Space and Enter.
 */
export type FocusKind = 'text' | 'control' | 'button' | 'other';

const CONTROL_INPUTS = ['checkbox', 'radio', 'range', 'color', 'file'];
const BUTTON_INPUTS = ['button', 'submit', 'reset'];

export function focusKind(target: EventTarget | null): FocusKind {
  if (!(target instanceof HTMLElement)) return 'other';
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return 'text';
  if (target instanceof HTMLInputElement) {
    if (BUTTON_INPUTS.includes(target.type)) return 'button';
    return CONTROL_INPUTS.includes(target.type) ? 'control' : 'text';
  }
  if (target instanceof HTMLSelectElement) return 'control';
  return target.closest('button, a[href], summary') ? 'button' : 'other';
}

/**
 * True when an editor command must not take `key` from the focused element. In a form control
 * only Ctrl/Cmd shortcuts stay with the editor: Delete in a switch must not delete the clip.
 */
export function isLeftToFocused(kind: FocusKind, key: string, withCtrlOrCmd: boolean): boolean {
  switch (kind) {
    case 'text':
      return true;
    case 'control':
      return !withCtrlOrCmd;
    case 'button':
      return key === ' ' || key === 'Enter';
    case 'other':
      return false;
  }
}
