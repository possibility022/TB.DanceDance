import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { Icon } from '../../../shared/ui/icon/icon';
import { ToolButton } from '../../../shared/ui/tool-button/tool-button';
import { PLAYER_SHORTCUTS } from './player-shortcuts';

/** The three buttons in the middle of the picture: five seconds back, play or pause, five forward. */
@Component({
  selector: 'app-transport',
  imports: [Icon, ToolButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'group', 'aria-label': 'Playback' },
  template: `
    <app-tool-button
      icon="back5"
      label="Back 5 seconds"
      [unavailable]="!ready()"
      (pressed)="step.emit(-5)"
    />
    <button
      type="button"
      class="play"
      [attr.aria-label]="playing() ? 'Pause' : 'Play'"
      [title]="(playing() ? 'Pause' : 'Play') + ' (' + shortcut + ')'"
      (click)="toggle.emit()"
    >
      <app-icon [name]="playing() ? 'pauseBars' : 'play'" [filled]="true" />
    </button>
    <app-tool-button
      icon="forward5"
      label="Forward 5 seconds"
      [unavailable]="!ready()"
      (pressed)="step.emit(5)"
    />
  `,
  styles: `
    :host {
      --tool-size: 4.25rem;
      --app-icon-size: 3rem;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: clamp(1.25rem, 7vw, 8rem);
    }
    /* A soft shadow instead of a disc: white keeps 3:1 also on a white picture. */
    app-tool-button,
    .play {
      border-radius: 50%;
      background: radial-gradient(
        closest-side,
        hsl(0 0% 0% / 0.5),
        hsl(0 0% 0% / 0.4) 65%,
        transparent
      );
    }
    .play {
      --app-icon-size: 3.75rem;
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 5.75rem;
      height: 5.75rem;
      padding: 0;
      border: 0;
      color: #fff;
      cursor: pointer;
      transition: scale 0.15s ease;
    }
    .play:hover {
      scale: 1.1;
    }
    .play:focus-visible {
      outline: 2px solid #fff;
      outline-offset: -2px;
    }
    /* A phone, or a window as low as one. */
    @media (max-width: 767px), (max-height: 480px) {
      :host {
        --tool-size: 3rem;
        --app-icon-size: 1.875rem;
      }
      .play {
        --app-icon-size: 2.25rem;
        width: 3.75rem;
        height: 3.75rem;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .play {
        transition: none;
      }
    }
  `,
})
export class Transport {
  /** Whether the button pauses: playing, or about to go on by itself. */
  readonly playing = input(false);
  /** False until the length is known: there is nowhere to step to. Play works all the same. */
  readonly ready = input(false);

  readonly toggle = output<void>();
  /** Go this many seconds on, or back. */
  readonly step = output<number>();

  readonly shortcut = PLAYER_SHORTCUTS.play;
}
