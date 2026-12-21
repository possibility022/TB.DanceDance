import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="box has-text-centered py-6 px-5 not-found">
      <p class="title is-1 has-text-primary-on-scheme mb-3" aria-hidden="true">404</p>
      <h1 class="title">Page not found</h1>
      <p class="subtitle">The page you’re looking for doesn’t exist or has moved.</p>
      <div class="buttons is-centered">
        <a class="button is-primary" routerLink="/">Back to home</a>
        <a class="button is-light" routerLink="/videos">Lesson recordings</a>
      </div>
    </div>
  `,
  styles: `
    .not-found {
      max-width: 36rem;
      margin: 2rem auto;
    }
  `,
})
export class NotFound {}
