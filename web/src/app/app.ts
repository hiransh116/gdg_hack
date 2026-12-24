import { Component, computed, inject, signal } from '@angular/core';
import { AccountService } from './account.service';

type Category = string;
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
  imageUrl?: string;
  sourceUrl?: string;
  priceType?: string;
  mrpPaise?: number;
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
  readonly account = inject(AccountService);
  readonly categories = computed(() => ['All items', ...new Set(this.products().filter(p => p.imageUrl).map(p => p.category))]);
  readonly sort = signal('featured');
  readonly resultPage = signal(1);
  readonly pageSize = 24;
  readonly failedImages = signal<Set<string>>(new Set());

  readonly selectedCategory = signal<Category>('All items');
  readonly query = signal('');
  readonly page = signal<'shop' | 'pools' | 'orders'>('shop');
  readonly products = computed<Product[]>(() => this.account.catalog().map((product) => ({ ...product, price: product.pricePaise / 100 } as Product)));
  readonly cart = this.account.savedCart;
  readonly pools = computed<Pool[]>(() => this.account.lobby().filter((pool) => pool.state === 'OPEN').map((pool) => ({
    ...pool, distance: 'Public pickup point', eta: 'Check pickup details', fee: 'At checkout', tint: 'pool-lilac', initials: [],
  } as Pool)));
  readonly joinedPools = this.account.memberships;
  readonly toast = signal('');
  readonly filteredProducts = computed(() => {
    const term = this.query().trim().toLowerCase();
    const matches = this.products().filter((product) => {
      if (!product.imageUrl && !this.quantity(product.id)) return false;
      const categoryMatch = this.selectedCategory() === 'All items' || product.category === this.selectedCategory();
      const textMatch = !term || `${product.name} ${product.brand} ${product.category} ${product.pack}`.toLowerCase().includes(term);
      return categoryMatch && textMatch;
    });
    return matches.sort((a,b) => this.sort() === 'price-low' ? a.price-b.price : this.sort() === 'price-high' ? b.price-a.price : this.sort() === 'name' ? a.name.localeCompare(b.name) : Number(!a.imageUrl)-Number(!b.imageUrl) || a.name.localeCompare(b.name));
  });
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.filteredProducts().length / this.pageSize)));
  readonly currentPage = computed(() => Math.min(this.resultPage(), this.pageCount()));
  readonly visibleProducts = computed(() => this.filteredProducts().slice((this.currentPage()-1)*this.pageSize, this.currentPage()*this.pageSize));
  readonly cartFull = computed(() => Object.keys(this.cart()).length >= 6);

  filterCategory(category: string): void { this.selectedCategory.set(category); this.resultPage.set(1); }
  search(value: string): void { this.query.set(value); this.resultPage.set(1); }
  changeSort(value: string): void { this.sort.set(value); this.resultPage.set(1); }
  imageFailed(id: string): void { this.failedImages.update(ids => new Set([...ids,id])); }
  readonly cartCount = computed(() => Object.values(this.cart()).reduce((sum, quantity) => sum + quantity, 0));
  readonly cartTotal = computed(() => this.products().reduce((sum, product) => sum + product.price * (this.cart()[product.id] ?? 0), 0));
  readonly cartItems = computed(() => this.products().filter((product) => (this.cart()[product.id] ?? 0) > 0));
  readonly joinedPoolDetails = computed(() => this.account.orders().map((order) => ({
    ...order,
    place: this.account.pickupPoints().find((point) => point.id === order.pickupPointId)?.label ?? 'Pickup point',
    distance: 'Public pickup', eta: order.state, fee: 'At checkout',
    members: order.memberIds.length, goal: order.capacity,
  })));

  async createPool(pickupPointId: string): Promise<void> {
    const poolId = crypto.randomUUID();
    await this.perform('createPool', { pickupPointId, requestId: poolId }, 'Pickup pool created');
    if (!this.account.error()) await this.joinPool(poolId);
  }

  quantity(productId: string): number {
    return this.cart()[productId] ?? 0;
  }

  async add(productId: string): Promise<void> {
    await this.perform('changeCart', { productId, delta: 1, requestId: crypto.randomUUID() }, 'Cart saved');
  }

  async decrement(productId: string): Promise<void> {
    await this.perform('changeCart', { productId, delta: -1, requestId: crypto.randomUUID() }, 'Cart saved');
  }

  async joinPool(poolId: string): Promise<void> {
    await this.perform('joinPool', { poolId }, 'You joined the pickup pool');
  }

  async perform(name: string, data: unknown, message: string): Promise<void> {
    if (this.account.busy()) return;
    this.account.busy.set(true);
    this.account.error.set('');
    try {
      await this.account.call(name, data);
      this.showToast(message);
    } catch (error) {
      this.account.error.set(error instanceof Error ? error.message : 'Could not save. Please retry.');
    } finally { this.account.busy.set(false); }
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
