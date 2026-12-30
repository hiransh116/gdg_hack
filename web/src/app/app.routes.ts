import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'discover' },
  { path: 'discover', loadComponent:()=>import('./pages/discover-page.component').then(m=>m.DiscoverPageComponent), title: 'Discover · CartSync' },
  { path: 'cart', loadComponent:()=>import('./pages/cart-page.component').then(m=>m.CartPageComponent), title: 'Cart · CartSync' },
  {
    path: 'pools',
    loadComponent: () => import('./pages/pools-page.component').then((m) => m.PoolsPageComponent),
    title: 'Nearby Pools · CartSync',
  },
  { path: 'orders', loadComponent:()=>import('./pages/orders-page.component').then(m=>m.OrdersPageComponent), title: 'My Orders · CartSync' },
  { path: 'groups/:id', loadComponent:()=>import('./pages/orders-page.component').then(m=>m.OrdersPageComponent), title: 'Pool Order · CartSync' },
  { path: 'wallet', loadComponent:()=>import('./pages/wallet-page.component').then(m=>m.WalletPageComponent), title: 'Payments · CartSync' },
  { path: 'privacy', loadComponent:()=>import('./pages/privacy-page.component').then(m=>m.PrivacyPageComponent), title: 'Privacy · CartSync' },
  { path: 'assistant', loadComponent:()=>import('./pages/assistant-page.component').then(m=>m.AssistantPageComponent), title: 'AI Assistant · CartSync' },
  { path: '**', redirectTo: 'discover' },
];
