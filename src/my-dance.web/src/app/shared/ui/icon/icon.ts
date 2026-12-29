import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Outlines on a 24 by 24 grid. */
const ICONS = {
  back: 'M15 5l-7 7 7 7',
  undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3',
  help: 'M9 9a3 3 0 1 1 4.5 2.6c-.9.5-1.5 1.1-1.5 2.1M12 17.2v.1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
  play: 'M7 4.5v15l12-7.5z',
  pause: 'M8 5v14M16 5v14',
  /** Two bars with a body, for `filled`. */
  pauseBars: 'M7 5.5h2.5v13H7zM14.5 5.5H17v13h-2.5z',
  toStart: 'M6 5v14M19 5.5v13L9 12z',
  toEnd: 'M18 5v14M5 5.5v13L15 12z',
  frameBack: 'M15 6l-6 6 6 6M19 8v8',
  frameForward: 'M9 6l6 6-6 6M5 8v8',
  split:
    'M6 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M6 15a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M8 8l12 10M8 16L20 6',
  duplicate: 'M9 9h11v11H9zM15 9V4H4v11h5',
  moveLeft: 'M20 12H5M11 6l-6 6 6 6',
  moveRight: 'M4 12h15M13 6l6 6-6 6',
  delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  add: 'M12 5v14M5 12h14',
  remove: 'M5 12h14',
  fit: 'M4 6v12M20 6v12M7.5 12h9M10 9l-3 3 3 3M14 9l3 3-3 3',
  rotate: 'M19 12a7 7 0 1 1-2.5-5.4M20 3v5h-5',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l5 5',
  film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9.7h4M4 14.3h4M16 9.7h4M16 14.3h4',
  back5: 'M5 12a7 7 0 1 0 2.5-5.4M4 3v5h5M13.5 10h-3l-.4 2.4h2a1.3 1.3 0 0 1 0 2.6h-2',
  forward5: 'M19 12a7 7 0 1 1-2.5-5.4M20 3v5h-5M13.5 10h-3l-.4 2.4h2a1.3 1.3 0 0 1 0 2.6h-2',
  loop: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3',
  volume: 'M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14',
  muted: 'M11 5L6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6',
  fullscreen: 'M8 3H4v4M16 3h4v4M4 17v4h4M20 17v4h-4',
  settings:
    'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  chevronRight: 'M9 6l6 6-6 6',
  chevronDown: 'M6 9l6 6 6-6',
  exitFullscreen: 'M8 3v4H4M16 3v4h4M4 17h4v4M20 17h-4v4',
} as const;

export type IconName = keyof typeof ICONS;

/**
 * Decoration only: the control around it carries the name. The editor began with it and still
 * uses its first name, `app-editor-icon`.
 */
@Component({
  selector: 'app-icon, app-editor-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg
      viewBox="0 0 24 24"
      [attr.fill]="filled() ? 'currentColor' : 'none'"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      focusable="false"
    >
      <path [attr.d]="path()" />
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
    svg {
      width: var(--app-icon-size, 1.25rem);
      height: var(--app-icon-size, 1.25rem);
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  /** Solid instead of an outline. */
  readonly filled = input(false);
  readonly path = computed(() => ICONS[this.name()]);
}
