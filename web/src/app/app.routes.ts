import { Routes } from '@angular/router';
import { DiscoverPageComponent } from './pages/discover-page.component';
import { CartPageComponent } from './pages/cart-page.component';
import { OrdersPageComponent } from './pages/orders-page.component';
import { WalletPageComponent } from './pages/wallet-page.component';
import { AssistantPageComponent } from './pages/assistant-page.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'discover' },
  { path: 'discover', component: DiscoverPageComponent, title: 'Discover · CartSync' },
  { path: 'cart', component: CartPageComponent, title: 'Cart · CartSync' },
  {
    path: 'pools',
    loadComponent: () => import('./pages/pools-page.component').then((m) => m.PoolsPageComponent),
    title: 'Nearby Pools · CartSync',
  },
  { path: 'orders', component: OrdersPageComponent, title: 'My Orders · CartSync' },
  { path: 'groups/:id', component: OrdersPageComponent, title: 'Pool Order · CartSync' },
  { path: 'wallet', component: WalletPageComponent, title: 'Wallet & Savings · CartSync' },
  { path: 'assistant', component: AssistantPageComponent, title: 'AI Assistant · CartSync' },
  { path: '**', redirectTo: 'discover' },
];
