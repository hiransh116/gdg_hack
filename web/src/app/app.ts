import { Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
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
export class App {
  readonly account = inject(AccountService);
  readonly store = inject(CartSyncStore);
  private readonly router = inject(Router);

  readonly showNotifications = signal(false);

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
