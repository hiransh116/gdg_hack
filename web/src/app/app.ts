
import {
  Component,
  ViewEncapsulation,
  computed,
  inject,
  signal,
  OnInit,
  OnDestroy
} from '@angular/core';

import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet
} from '@angular/router';

import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { AccountService } from './account.service';
import { CartSyncStore } from './services/cartsync-store.service';
import { formatRupees } from './models/cartsync.models';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  styleUrl: './app.scss',
  templateUrl: './app.html',
  encapsulation: ViewEncapsulation.None,
})
export class App implements OnInit, OnDestroy {

  readonly account = inject(AccountService);
  readonly store = inject(CartSyncStore);
  private readonly router = inject(Router);

  readonly showNotifications = signal(false);
  readonly showProfile = signal(false);

  // Theme preference: 'auto' (time-based) or manual 'light' / 'dark'
  readonly themeMode = signal<'auto' | 'light' | 'dark'>(this.readSavedThemeMode());
  private readonly autoDark = signal(this.computeAutoDark());
  readonly isDarkTheme = computed(() => {
    const mode = this.themeMode();
    if (mode === 'dark') return true;
    if (mode === 'light') return false;
    return this.autoDark();
  });

  private themeTimer: ReturnType<typeof setInterval> | undefined;

  ngOnInit(): void {
    this.updateTheme();
    this.themeTimer = setInterval(() => {
      this.updateTheme();
    }, 60_000);
  }

  ngOnDestroy(): void {
    if (this.themeTimer) {
      clearInterval(this.themeTimer);
    }
  }

  private readSavedThemeMode(): 'auto' | 'light' | 'dark' {
    try {
      const saved = window.localStorage?.getItem('cartsync.theme');
      if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
    } catch { /* ignore storage restrictions */ }
    return 'auto';
  }

  private computeAutoDark(): boolean {
    const currentHour = new Date().getHours();
    return currentHour >= 19 || currentHour < 6;
  }

  private updateTheme(): void {
    this.autoDark.set(this.computeAutoDark());
  }

  cycleThemeMode(): void {
    const next: Record<'auto' | 'light' | 'dark', 'auto' | 'light' | 'dark'> = {
      auto: 'dark',
      dark: 'light',
      light: 'auto',
    };
    const chosen = next[this.themeMode()];
    this.themeMode.set(chosen);
    try {
      window.localStorage?.setItem('cartsync.theme', chosen);
    } catch { /* ignore */ }
  }

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url || '/discover' },
  );

  readonly pageTitle = computed(() => {
    const url = this.currentUrl();
    if (url.startsWith('/cart')) return 'Cart';
    if (url.startsWith('/pools')) return 'Nearby pools';
    if (url.startsWith('/groups/')) return 'Pool details';
    if (url.startsWith('/orders')) return 'My orders';
    if (url.startsWith('/wallet')) return 'Payments';
    if (url.startsWith('/privacy')) return 'Privacy & account';
    if (url.startsWith('/assistant')) return 'AI assistant';
    return 'Discover';
  });

  formatMoney(paise: number): string {
    return formatRupees(paise);
  }

  toggleNotifications(): void {
    const next = !this.showNotifications();
    this.showNotifications.set(next);
    if (next) {
      this.showProfile.set(false);
      this.store.markAllNotificationsRead();
    }
  }

  toggleProfile(): void {
    const next = !this.showProfile();
    this.showProfile.set(next);
    if (next) this.showNotifications.set(false);
  }
}
