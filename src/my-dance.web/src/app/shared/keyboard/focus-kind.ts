/** Which keys belong to the focused element, so page shortcuts can leave them alone. */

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
 * True when a page shortcut must not take `key` from the focused element. In a form control
 * only Ctrl/Cmd shortcuts stay with the page: Delete in a switch must not delete the clip.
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
