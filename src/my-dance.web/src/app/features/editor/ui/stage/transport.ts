import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { formatTime } from '../../model/timeline';
import { EditorSession } from '../editor-session';
import { SHORTCUTS } from '../shortcuts';
import { EditorIcon } from '../shared/icon';
import { ToolButton } from '../shared/tool-button';

/** Play, step and the clock. */
@Component({
  selector: 'app-transport',
  imports: [EditorIcon, ToolButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'group', 'aria-label': 'Playback' },
  template: `
    <div class="buttons-row">
      <app-tool-button
        icon="toStart"
        label="Go to the start"
        shortcut="Home"
        [unavailable]="empty()"
        (pressed)="session.seek(0)"
      />
      <app-tool-button
        icon="frameBack"
        label="One frame back"
        shortcut="←"
        [unavailable]="empty()"
        (pressed)="session.stepFrames(-1)"
      />
      <button
        type="button"
        class="play"
        [attr.aria-label]="playing() ? 'Pause' : 'Play'"
        [title]="(playing() ? 'Pause' : 'Play') + ' (' + shortcuts.play + ')'"
        [attr.aria-disabled]="empty() ? 'true' : null"
        (click)="session.togglePlay()"
      >
        <app-editor-icon [name]="playing() ? 'pause' : 'play'" />
      </button>
      <app-tool-button
        icon="frameForward"
        label="One frame forward"
        shortcut="→"
        [unavailable]="empty()"
        (pressed)="session.stepFrames(1)"
      />
    </div>
    <p class="clock">
      <span class="is-sr-only">Position </span>{{ formatTime(session.player.time()) }}
      <span class="total">/ {{ formatTime(session.duration()) }}</span>
    </p>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      padding: 0.35rem 0.75rem;
    }
    .buttons-row {
      grid-column: 2;
      display: flex;
      align-items: center;
      gap: 0.25rem;
    }
    .play {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 2.75rem;
      height: 2.75rem;
      margin: 0 0.25rem;
      border: 0;
      border-radius: 50%;
      background: var(--bulma-text-strong);
      color: var(--bulma-scheme-main);
      cursor: pointer;
    }
    .play:hover {
      background: var(--bulma-text);
    }
    .play:focus-visible {
      outline: 2px solid var(--bulma-link);
      outline-offset: 2px;
    }
    .play[aria-disabled] {
      opacity: 0.4;
      cursor: default;
    }
    .clock {
      justify-self: end;
      font-size: 0.875rem;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      color: var(--bulma-text-strong);
    }
    .total {
      color: var(--bulma-text);
    }
    @media (max-width: 479px) {
      :host {
        grid-template-columns: auto 1fr;
      }
      .buttons-row {
        grid-column: 1;
      }
    }
  `,
})
export class Transport {
  readonly session = inject(EditorSession);
  readonly playing = this.session.player.playing;
  readonly shortcuts = SHORTCUTS;
  readonly formatTime = formatTime;

  empty(): boolean {
    return this.session.duration() === 0;
  }
}
