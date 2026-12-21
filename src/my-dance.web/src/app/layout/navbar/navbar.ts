import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import { ConfigService } from '../../core/config/config.service';

@Component({
  selector: 'app-navbar',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './navbar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class Navbar {
  private readonly auth = inject(AuthService);
  private readonly config = inject(ConfigService);

  readonly isAuthenticated = this.auth.isAuthenticated;
  readonly menuOpen = signal(false);
  private readonly burger = viewChild<ElementRef<HTMLButtonElement>>('burger');

  readonly privacyUrl = computed(() => `${this.config.config().authUrl}/policy/dancedanceapp`);

  toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  closeMenu(): void {
    this.menuOpen.set(false);
  }

  /** Escape closes the open mobile menu and returns to its button. */
  onEscape(): void {
    if (this.menuOpen()) {
      this.closeMenu();
      this.burger()?.nativeElement.focus();
    }
  }

  login(): void {
    this.closeMenu();
    this.auth.login();
  }

  logout(): void {
    this.closeMenu();
    this.auth.logout().subscribe();
  }
}
