import { Component, computed, signal } from '@angular/core';

type Category = 'All items' | 'Groceries' | 'Snacks' | 'Drinks' | 'Home';
type Product = {
  id: string;
  name: string;
  brand: string;
  pack: string;
  price: number;
  category: Exclude<Category, 'All items'>;
  emoji: string;
  color: string;
  note: string;
};
type Pool = {
  id: string;
  place: string;
  distance: string;
  members: number;
  goal: number;
  eta: string;
  fee: string;
  tint: string;
  initials: string[];
};

@Component({
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  readonly categories: Category[] = ['All items', 'Groceries', 'Snacks', 'Drinks', 'Home'];
  readonly products: Product[] = [
    { id: 'milk', name: 'Taaza toned milk', brand: 'Amul', pack: '500 ml', price: 28, category: 'Groceries', emoji: '🥛', color: 'sky', note: 'Everyday essential' },
    { id: 'bread', name: 'Whole wheat bread', brand: 'English Oven', pack: '400 g', price: 45, category: 'Groceries', emoji: '🍞', color: 'sand', note: 'Freshly baked' },
    { id: 'bananas', name: 'Fresh bananas', brand: 'Local produce', pack: '6 pieces', price: 38, category: 'Groceries', emoji: '🍌', color: 'lemon', note: 'Good for sharing' },
    { id: 'chips', name: 'Classic salted chips', brand: "Lay's", pack: '52 g', price: 20, category: 'Snacks', emoji: '🥔', color: 'peach', note: 'Study break pick' },
    { id: 'coffee', name: 'Classic instant coffee', brand: 'Nescafé', pack: '50 g', price: 165, category: 'Drinks', emoji: '☕', color: 'rose', note: 'Late night fuel' },
    { id: 'soap', name: 'Neem face wash', brand: 'Himalaya', pack: '100 ml', price: 115, category: 'Home', emoji: '🧴', color: 'mint', note: 'Personal care' },
  ];
  readonly initialPools: Pool[] = [
    { id: 'library', place: 'Central Library Gate', distance: '280 m away', members: 3, goal: 5, eta: 'Closes in 12 min', fee: '₹12 est.', tint: 'pool-lilac', initials: ['A', 'R', 'S'] },
    { id: 'main-gate', place: 'Main Gate pickup point', distance: '450 m away', members: 2, goal: 4, eta: 'Closes in 24 min', fee: '₹18 est.', tint: 'pool-apricot', initials: ['K', 'M'] },
  ];

  readonly selectedCategory = signal<Category>('All items');
  readonly query = signal('');
  readonly page = signal<'shop' | 'pools' | 'orders'>('shop');
  readonly cart = signal<Record<string, number>>({});
  readonly pools = signal(this.initialPools);
  readonly joinedPools = signal<string[]>([]);
  readonly toast = signal('');
  readonly filteredProducts = computed(() => {
    const term = this.query().trim().toLowerCase();
    return this.products.filter((product) => {
      const categoryMatch = this.selectedCategory() === 'All items' || product.category === this.selectedCategory();
      const textMatch = !term || `${product.name} ${product.brand} ${product.category}`.toLowerCase().includes(term);
      return categoryMatch && textMatch;
    });
  });
  readonly cartCount = computed(() => Object.values(this.cart()).reduce((sum, quantity) => sum + quantity, 0));
  readonly cartTotal = computed(() => this.products.reduce((sum, product) => sum + product.price * (this.cart()[product.id] ?? 0), 0));
  readonly cartItems = computed(() => this.products.filter((product) => (this.cart()[product.id] ?? 0) > 0));
  readonly joinedPoolDetails = computed(() => this.pools().filter((pool) => this.joinedPools().includes(pool.id)));

  quantity(productId: string): number {
    return this.cart()[productId] ?? 0;
  }

  add(productId: string): void {
    this.cart.update((current) => ({ ...current, [productId]: (current[productId] ?? 0) + 1 }));
    this.showToast('Added to your cart');
  }

  decrement(productId: string): void {
    this.cart.update((current) => {
      const next = { ...current };
      const quantity = (next[productId] ?? 0) - 1;
      if (quantity <= 0) delete next[productId];
      else next[productId] = quantity;
      return next;
    });
  }

  joinPool(poolId: string): void {
    if (this.joinedPools().includes(poolId)) return;
    this.joinedPools.update((current) => [...current, poolId]);
    this.pools.update((current) => current.map((pool) => pool.id === poolId ? { ...pool, members: Math.min(pool.goal, pool.members + 1) } : pool));
    this.showToast('You joined the pickup pool');
  }

  openPools(): void {
    this.page.set('pools');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  showToast(message: string): void {
    this.toast.set(message);
    window.setTimeout(() => {
      if (this.toast() === message) this.toast.set('');
    }, 2400);
  }
}
