import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { AuthService } from '../../../core/auth/auth.service';

/** Icon keys for the capability cards; rendered as decorative inline SVGs. */
type CapabilityIcon = 'trophy' | 'library' | 'collection';

interface CapabilityDescriptor {
  readonly icon: CapabilityIcon;
  readonly title: string;
  readonly description: string;
}

/**
 * Public introduction shown on the home page to visitors who are not logged in.
 * Explains, in priority order, what the application lets people do, with a
 * sign-in call to action at the top and after the descriptions.
 */
@Component({
  selector: 'app-landing',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './landing.html',
  styles: `
    :host {
      display: block;
    }

    /* Bulma's teal hero, with its dark "invert" text (about 9:1), rounded off from the navbar. */
    .landing-hero {
      position: relative;
      overflow: hidden;
      border-radius: var(--bulma-radius-large);
      background-image:
        radial-gradient(circle at 12% 18%, hsl(0 0% 100% / 0.28), transparent 32%),
        radial-gradient(circle at 88% 82%, hsl(0 0% 100% / 0.22), transparent 30%),
        linear-gradient(
          135deg,
          var(--bulma-primary) 0%,
          hsl(var(--bulma-primary-h) var(--bulma-primary-s) 52%) 100%
        );
    }

    .landing-hero__title {
      font-size: clamp(2.5rem, 6vw, 4rem);
      margin-bottom: 1.25rem;
      letter-spacing: -0.02em;
    }

    .landing-hero__lead {
      max-width: 42rem;
      margin: 0 auto 2rem;
      line-height: 1.45;
    }

    @media screen and (max-width: 768px) {
      .landing-hero .hero-body {
        padding: 3rem 1.25rem;
      }

      .landing-hero__lead {
        font-size: 1.125rem;
      }
    }

    .landing-hero__cta {
      min-width: 10rem;
      font-weight: 700;
    }

    .landing-hero__cta:focus-visible {
      outline-color: var(--bulma-primary-invert);
    }

    .landing-capabilities {
      padding-inline: 0;
    }

    .landing-intro {
      margin-bottom: 0;
    }

    .landing-capability {
      height: 100%;
      padding: 1.75rem 1.5rem;
      border: 1px solid var(--bulma-border-weak);
      box-shadow: var(--app-card-shadow);
    }

    .landing-capability__icon {
      display: inline-grid;
      width: 4rem;
      height: 4rem;
      place-items: center;
      margin-bottom: 1rem;
      border-radius: 999px;
      background: var(--app-accent-soft);
      color: var(--app-accent);
    }
  `,
})
export class Landing {
  private readonly auth = inject(AuthService);

  /** Ordered by importance — competitions & events, personal library, then sharing. */
  readonly capabilities: readonly CapabilityDescriptor[] = [
    {
      icon: 'trophy',
      title: 'Competitions & events',
      description:
        'Group your footage by competition or event — your starts, your recordings, all in one place.',
    },
    {
      icon: 'library',
      title: 'Your personal library',
      description:
        'Upload and keep your own recordings, neatly organised by the groups and classes you attend.',
    },
    {
      icon: 'collection',
      title: 'Share for feedback',
      description:
        'Send any recording to a coach or peer with a single link — no account needed on their end.',
    },
  ];

  login(): void {
    this.auth.login();
  }
}
