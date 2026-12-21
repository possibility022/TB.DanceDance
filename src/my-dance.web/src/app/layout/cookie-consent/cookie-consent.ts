import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

import { ConfigService } from '../../core/config/config.service';

const CONSENT_COOKIE = 'tbdancedanceappcookiesaccepted';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

@Component({
  selector: 'app-cookie-consent',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (visible()) {
      <div class="notification is-primary is-light cookie-consent" role="region" aria-label="Cookie consent">
        <div class="cookie-consent__body">
          <p>
            We use cookies to keep you signed in and remember your preferences. See our
            <a [href]="privacyUrl()" target="_blank" rel="noopener">privacy policy</a>.
          </p>
          <button type="button" class="button is-primary" (click)="accept()">Accept</button>
        </div>
      </div>
    }
  `,
  styles: `
    .cookie-consent {
      position: fixed;
      inset: auto 1rem 1rem 1rem;
      max-width: 44rem;
      margin: 0 auto;
      border-radius: var(--bulma-radius-large);
      box-shadow: var(--bulma-shadow);
      z-index: 30;
    }
    .cookie-consent__body {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem 1rem;
    }
    .cookie-consent__body p {
      flex: 1 1 14rem;
    }
    /* Short or narrow screens: a slim bar at the bottom that covers as little as possible. */
    @media (max-height: 600px), (max-width: 768px) {
      .cookie-consent {
        inset: auto 0 0 0;
        max-width: none;
        border-radius: 0;
        padding: 0.75rem 1rem;
        font-size: 0.875rem;
      }
    }
  `,
})
export class CookieConsent {
  private readonly doc = inject(DOCUMENT);
  private readonly config = inject(ConfigService);

  readonly visible = signal(!this.hasConsent());
  readonly privacyUrl = computed(() => `${this.config.config().authUrl}/policy/dancedanceapp`);

  accept(): void {
    this.doc.cookie = `${CONSENT_COOKIE}=true; path=/; max-age=${ONE_YEAR_SECONDS}; SameSite=Lax`;
    this.visible.set(false);
  }

  private hasConsent(): boolean {
    return this.doc.cookie
      .split('; ')
      .some((entry) => entry.startsWith(`${CONSENT_COOKIE}=`));
  }
}
