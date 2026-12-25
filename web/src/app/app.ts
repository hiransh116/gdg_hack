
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

  // Stores whether dark theme should be active
  readonly isDarkTheme = signal(false);

  private themeTimer: ReturnType<typeof setInterval> | undefined;

  ngOnInit(): void {
    // Check theme immediately when website loads
    this.updateTheme();

    // Check again every 60 seconds
    this.themeTimer = setInterval(() => {
      this.updateTheme();
    }, 60_000);
  }

  ngOnDestroy(): void {
    if (this.themeTimer) {
      clearInterval(this.themeTimer);
    }
  }

  private updateTheme(): void {
    const currentHour = new Date().getHours();

    // Dark theme: 7 PM to 5:59 AM
    const shouldBeDark = currentHour >= 19 || currentHour < 6;

    this.isDarkTheme.set(shouldBeDark);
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
    if (url.startsWith('/wallet')) return 'Wallet & savings';
    if (url.startsWith('/assistant')) return 'AI assistant';
    return 'Discover';
  });

  formatMoney(paise: number): string {
    return formatRupees(paise);
  }

  toggleNotifications(): void {
    const next = !this.showNotifications();
    this.showNotifications.set(next);
    if (next) this.store.markAllNotificationsRead();
  }
}
