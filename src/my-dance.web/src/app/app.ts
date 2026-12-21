import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { Navbar } from './layout/navbar/navbar';
import { CookieConsent } from './layout/cookie-consent/cookie-consent';
import { ConfirmHost } from './shared/ui/confirm/confirm-host';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Navbar, CookieConsent, ConfirmHost],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  /** For routes that want the whole window, through `data: { fullWidth: true }`. */
  readonly fullWidth = signal(false);

  /**
   * Moves focus to the page content. A plain `#main-content` link would resolve against
   * `<base href="/">` and navigate to the home page instead.
   */
  skipToMain(event: Event, main: HTMLElement): void {
    event.preventDefault();
    main.focus();
  }
}
