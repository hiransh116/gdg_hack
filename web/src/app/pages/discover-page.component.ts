import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CartSyncStore } from '../services/cartsync-store.service';
import { MAX_CART_LINES, formatRupees } from '../models/cartsync.models';

@Component({
  selector: 'app-discover-page',
  imports: [RouterLink],
  styleUrl: './discover-catalog.scss',
  template: `
    <section class="welcome-row">
      <div>
        <p class="eyebrow">Group shopping across India</p>
        <h1>
          Welcome, {{ store.account.user()?.displayName?.split(' ')?.[0] || 'friend' }}
        </h1>
        <p class="subheading">Combine everyday orders anywhere in India and pick up together.</p>
      </div>
      <div class="weather-pill">
        <span>☀</span>
        <div>
          <strong>Great day to pool</strong>
          <small>{{ store.openPools().length }} open pickup pools</small>
        </div>
      </div>
    </section>

    <section class="hero-banner">
      <div class="hero-copy">
        <div class="hero-kicker">Neighbourhood pickup</div>
        <h2>Your list.<br />Their list. <em>One trip.</em></h2>
        <p>Join a nearby order in your city, split the delivery, and meet at a public pickup spot.</p>
        <a class="hero-button" routerLink="/pools">Find your people</a>
      </div>
      <div class="hero-art" aria-hidden="true"></div>
    </section>

    <section class="stats-strip">
      <div class="stat-cell">
        <span class="stat-icon green-icon">↗</span>
        <span>
          <strong>{{ store.openPools().length }} pools</strong>
          <small>open for joining</small>
        </span>
      </div>
      <div class="stat-cell">
        <span class="stat-icon yellow-icon">♧</span>
        <span>
          <strong>{{ store.orders().length }} orders</strong>
          <small>in your account</small>
        </span>
      </div>
      <div class="stat-cell">
        <span class="stat-icon lilac-icon">⌖</span>
        <span>
          <strong>{{ store.maxWalkM() }} m radius</strong>
          <small>{{ store.customLocationLabel() || store.selectedLandmark().label }}</small>
        </span>
      </div>
    </section>

    @if (store.activeOrder(); as active) {
      <div class="locked-banner" role="status">
        <div>
          <strong>Cart locked to active pool ({{ active.state }})</strong>
          <small>Complete or leave your pool at {{ store.pickupLabel(active.pickupPointId) }} before editing items.</small>
        </div>
        <a class="hero-button compact-btn" [routerLink]="['/groups', active.id]">View pool</a>
      </div>
    }

    <section class="delivery-area" aria-label="Delivery availability area">
      <div><p class="eyebrow">Your catalogue area</p><h2>⌖ {{ store.deliveryPincode() === '136027' ? 'Kaithal · ' : '' }}{{ store.deliveryPincode() }}</h2>
        <p>Stock checks are separate from your pool pickup spot. Confirm delivery at your exact address with the retailer.</p></div>
      <form (submit)="$event.preventDefault(); applyPincode()">
        <label for="delivery-pin">Delivery PIN code</label>
        <div><input id="delivery-pin" inputmode="numeric" pattern="[1-9][0-9]{5}" maxlength="6" required [value]="pinDraft()" (input)="pinDraft.set($any($event.target).value)" />
        <button type="submit">Update area</button></div>
        @if (pinError()) { <small role="alert">{{ pinError() }}</small> }
      </form>
    </section>

    <section class="category-directory" aria-label="Shop by department">
      <div class="directory-heading"><div><p class="eyebrow">Everyday, and a little more</p><h2>Shop by department</h2></div><button (click)="filterCategory('All items')">See all {{ browseProducts().length }} products →</button></div>
      <div class="department-grid">
        @for (category of departments(); track category.name) {
          <button [class.active]="selectedCategory() === category.name" (click)="filterCategory(category.name)">
            @if (category.imageUrl) { <img [src]="category.imageUrl" alt="" loading="lazy" width="80" height="80" referrerpolicy="no-referrer" /> }
            <strong>{{ category.name }}</strong><small>{{ category.count }} products</small>
          </button>
        }
      </div>
    </section>

    <section class="section-heading shop-heading" id="catalog-products">
      <div>
        <p class="eyebrow">Catalogue</p>
        <h2>Pick your essentials <span>↘</span></h2>
      </div>
      <label class="search-box">
        <span>⌕</span>
        <input
          aria-label="Search products"
          placeholder="Search products, brands, packs..."
          [value]="query()"
          (input)="search($any($event.target).value)"
        />
        @if (query()) {
          <button type="button" class="clear-search" aria-label="Clear search" (click)="search('')">✕</button>
        }
      </label>
    </section>

    <section class="shop-layout">
      <div class="catalog-column">
        <div class="category-row" aria-label="Product categories">
          @for (category of categories(); track category.name) {
            <button
              class="category-chip"
              [class.selected]="selectedCategory() === category.name"
              [attr.aria-pressed]="selectedCategory() === category.name"
              (click)="filterCategory(category.name)"
            >
              <span>{{ category.name }}</span>
              <small class="chip-count">{{ category.count }}</small>
            </button>
          }
        </div>

        <div class="catalog-toolbar">
          <span>{{ filteredProducts().length }} products · page {{ currentPage() }} of {{ pageCount() }}</span>
          @if (selectedCategory() !== 'All items' && subcategories().length > 0) {
            <label>Browse
              <select aria-label="Product subcategory" [value]="selectedSubcategory()" (change)="selectedSubcategory.set($any($event.target).value); resultPage.set(1)">
                <option value="">All in this department</option>
                @for (name of subcategories(); track name) { <option [value]="name">{{ name }}</option> }
              </select>
            </label>
          }
          <label>Stock
            <select aria-label="Filter availability" [value]="stockFilter()" (change)="stockFilter.set($any($event.target).value); resultPage.set(1)">
              <option value="all">All products</option><option value="available">Recently observed in stock</option>
              <option value="unavailable">Not available</option><option value="unknown">Not verified</option>
            </select>
          </label>
          <label>
            Show
            <select aria-label="Products per page" [value]="pageSize()" (change)="pageSize.set(+$any($event.target).value); resultPage.set(1)">
              <option value="24">24 per page</option><option value="48">48 per page</option><option value="96">96 per page</option>
            </select>
          </label>
          <label>
            Sort
            <select aria-label="Sort products" [value]="sort()" (change)="changeSort($any($event.target).value)">
              <option value="featured">Featured</option>
              <option value="price-low">Price: low to high</option>
              <option value="price-high">Price: high to low</option>
              <option value="name">Name: A to Z</option>
            </select>
          </label>
        </div>

        <p class="catalog-context">
          Reference prices, not a live retailer feed. Stock observations expire after 6 hours; “not verified” does not mean sold out. Planning carts support up to {{ maxLines }} different products
          ({{ store.cartLinesCount() }}/{{ maxLines }} used).
        </p>

        <div class="product-grid">
          @for (product of visibleProducts(); track product.id) {
            <article class="product-card">
              <div class="product-art" [class]="product.color || 'sky'">
                @if (discountPct(product) > 0) {
                  <span class="discount-tag">{{ discountPct(product) }}% OFF</span>
                }
                @if (product.imageUrl && !failedImages().has(product.id)) {
                  <img
                    class="product-photo"
                    [src]="product.imageUrl"
                    [alt]="product.name + ', ' + product.pack"
                    loading="lazy"
                    decoding="async"
                    width="240"
                    height="180"
                    referrerpolicy="no-referrer"
                    (error)="imageFailed(product.id)"
                  />
                } @else {
                  <span class="photo-fallback">Product photo unavailable</span>
                }
                @if (store.quantity(product.id) > 0) {
                  <span class="in-cart-tag">{{ store.quantity(product.id) }} in cart</span>
                }
              </div>
              <div class="product-info">
                <div>
                  <p class="product-brand">{{ product.category }}</p>
                  <h3>{{ product.name }}</h3>
                  <p class="product-pack">{{ product.pack }}</p>
                  <small class="stock-label" [attr.data-stock]="store.availability(product)">{{ stockLabel(product) }}</small>
                </div>
                <div class="product-buy">
                  <div class="product-price">
                    <div class="price-line">
                      <span>{{ formatMoney(product.pricePaise) }}</span>
                      @if (product.mrpPaise && product.mrpPaise > product.pricePaise) {
                        <s class="mrp-strike">{{ formatMoney(product.mrpPaise) }}</s>
                      }
                    </div>
                    <small>{{ product.priceType === 'reference' ? 'reference price' : 'demo price' }}</small>
                  </div>
                  @if (store.quantity(product.id) === 0) {
                    <button
                      class="add-button"
                      [disabled]="store.cartLocked() || store.cartFull() || store.availability(product) === 'unavailable'"
                      (click)="store.addProduct(product.id)"
                      [attr.aria-label]="'Add ' + product.name"
                      [title]="store.cartFull() ? 'Max 6 different products per demo cart' : 'Add to cart'"
                    >
                      +
                    </button>
                  } @else {
                    <div class="quantity-control">
                      <button
                        [disabled]="store.cartLocked()"
                        (click)="store.decrementProduct(product.id)"
                        [attr.aria-label]="'Remove one ' + product.name"
                      >
                        −
                      </button>
                      <b>{{ store.quantity(product.id) }}</b>
                      <button
                        (click)="store.addProduct(product.id)"
                        [attr.aria-label]="'Add one ' + product.name"
                        [disabled]="store.cartLocked() || store.availability(product) === 'unavailable'"
                      >
                        +
                      </button>
                    </div>
                  }
                </div>
              </div>
            </article>
          } @empty {
            <div class="empty-state">
              <span>⌕</span>
              <h3>No essentials found</h3>
              <p>Try another search or category.</p>
              <button (click)="search(''); filterCategory('All items'); stockFilter.set('all')">Clear filters</button>
            </div>
          }
        </div>

        @if (pageCount() > 1) {
          <nav class="catalog-pagination" aria-label="Catalog pages">
            <button [disabled]="currentPage() === 1" (click)="resultPage.set(currentPage() - 1)">← Previous</button>
            <span aria-live="polite">Page {{ currentPage() }} of {{ pageCount() }}</span>
            <button [disabled]="currentPage() === pageCount()" (click)="resultPage.set(currentPage() + 1)">Next →</button>
          </nav>
        }

        <p class="catalog-disclaimer">
          Independent CartSync pilot. Product images and listings belong to their respective owners. Prices and stock vary by address and time. CartSync does not place retailer orders; hosts purchase externally. Direct UPI reimbursements use real money and manual confirmation.
        </p>
      </div>

      <aside class="pool-column">
        <div class="pool-panel">
          <div class="panel-heading">
            <div>
              <p class="eyebrow">NEAR YOUR PICKUP SPOT</p>
              <h2>Happening now <span class="live-pulse"></span></h2>
            </div>
            <a class="round-arrow" routerLink="/pools" aria-label="View all nearby pools">↗</a>
          </div>
          <div class="radius-line">
            <span class="location-pin">⌖</span>
            <span>{{ store.areaDisplayLabel() }}</span>
            <select
              class="radius-chip"
              aria-label="Select walking radius"
              [value]="store.maxWalkM()"
              (change)="store.setMaxWalkM(+$any($event.target).value)"
            >
              <option [value]="100">100 m</option>
              <option [value]="250">250 m</option>
              <option [value]="500">500 m</option>
              <option [value]="750">750 m</option>
              <option [value]="1000">1000 m</option>
              <option [value]="2500">2500 m</option>
              <option [value]="5000">5000 m</option>
            </select>
          </div>

          @for (pool of store.openPools().slice(0, 3); track pool.id) {
            <article class="pool-card">
              <div class="pool-card-top">
                <div class="pool-illustration pool-lilac">
                  <span class="pin-large">⌖</span>
                  <span class="route-line"></span>
                  <span class="pin-small">●</span>
                </div>
                <span class="pool-status"><i></i> {{ pool.minsLeft }}m left</span>
              </div>
              <div class="pool-card-body">
                <div class="pool-title-row">
                  <div>
                    <h3>{{ pool.place }}</h3>
                    <p>
                      {{ pool.distM !== null ? pool.distM + ' m away' : 'Public pickup' }}
                      <span>·</span>
                      Subtotal {{ formatMoney(pool.subtotalPaise || 0) }}
                    </p>
                  </div>
                  <span class="fee-pill">~{{ formatMoney(pool.estimatedSharePaise) }} share</span>
                </div>
                <div class="pool-progress-row">
                  <span><b>{{ pool.members }}/{{ pool.goal }}</b> joined</span>
                  <span>{{ pool.thresholdPct }}% threshold</span>
                </div>
                <div class="progress-track">
                  <span [style.width.%]="(pool.members / pool.goal) * 100"></span>
                </div>
                <button
                  class="join-button"
                  [class.joined]="pool.joined"
                  [disabled]="pool.joined || store.account.busy() || store.cartCount() === 0 || (store.cartLocked() && !pool.joined) || pool.members >= pool.goal"
                  (click)="store.joinPool(pool.id)"
                >
                  @if (pool.joined) {
                    You’re in ✓
                  } @else if (store.cartCount() === 0) {
                    Add items to join
                  } @else if (store.cartLocked()) {
                    In another pool
                  } @else if (pool.members >= pool.goal) {
                    Pool full
                  } @else {
                    Join this pool ↗
                  }
                </button>
              </div>
            </article>
          } @empty {
            <p class="empty-inline">No open pools right now. Add items and host one!</p>
          }

          <a class="all-pools-link" routerLink="/pools">See all nearby pools <span>→</span></a>
        </div>

        <div class="pickup-tip">
          <span class="tip-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/>
            </svg>
          </span>
          <div>
            <strong>Need help building a cart?</strong>
            <p>Ask the grounded Gemini Cart Assistant or paste your shopping list.</p>
            <a class="inline-link" routerLink="/assistant">Open AI Assistant →</a>
          </div>
        </div>
      </aside>
    </section>

    <footer class="catalog-footer">
      <div class="useful-links"><h2>Useful links</h2><div>
        <a routerLink="/discover">Discover</a><a routerLink="/pools">Nearby pools</a><a routerLink="/cart">Your cart</a>
        <a routerLink="/orders">Your orders</a><a routerLink="/wallet">Payments & refunds</a><a routerLink="/assistant">Shopping assistant</a>
        <a routerLink="/privacy">Privacy & security</a><a href="https://blinkit.com" target="_blank" rel="noopener noreferrer">Check retailer stock ↗</a>
      </div></div>
      <div class="footer-categories"><div class="directory-heading"><h2>Categories</h2><button (click)="filterCategory('All items')">See all</button></div>
        <div>@for (category of departments(); track category.name) { <a href="#catalog-products" (click)="$event.preventDefault(); filterCategory(category.name); scrollToCatalog()">{{ category.name }}</a> }</div>
      </div>
      <p class="footer-note">CartSync · Built for shopping together. A private four-member student pilot. No retailer affiliation.</p>
    </footer>
  `,
})
export class DiscoverPageComponent {
  readonly store = inject(CartSyncStore);
  readonly maxLines = MAX_CART_LINES;

  readonly selectedCategory = signal<string>('All items');
  readonly selectedSubcategory = signal('');
  readonly query = signal('');
  readonly sort = signal('featured');
  readonly resultPage = signal(1);
  readonly stockFilter = signal('all');
  readonly pinDraft = signal(this.store.deliveryPincode());
  readonly pinError = signal('');
  readonly pageSize = signal(24);
  readonly failedImages = signal<Set<string>>(new Set());
  readonly browseProducts = computed(() => this.store.products().filter(p =>
    p.imageUrl || this.store.quantity(p.id) > 0 || (!p.id.startsWith('in-') && p.priceType !== 'demo' && !p.emoji),
  ));
  readonly subcategories = computed(() => [...new Set(this.browseProducts()
    .filter(p => p.category === this.selectedCategory()).map(p => p.subcategory).filter((name): name is string => Boolean(name)))].sort());

  readonly categories = computed(() => {
    const counts = new Map<string, number>();
    for (const p of this.browseProducts()) {
      if (p.category) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    }
    return [
      { name: 'All items', count: this.browseProducts().length },
      ...Array.from(counts.entries()).map(([name, count]) => ({ name, count })),
    ];
  });

  readonly departments = computed(() => this.categories().slice(1).sort((a, b) => a.name.localeCompare(b.name)).map(category => ({
    ...category, imageUrl: this.browseProducts().find(p => p.category === category.name && p.imageUrl)?.imageUrl,
  })));

  applyPincode(): void {
    const pin = this.pinDraft().trim();
    if (!/^[1-9]\d{5}$/.test(pin)) { this.pinError.set('Enter a valid six-digit Indian PIN code.'); return; }
    this.pinError.set(''); this.store.deliveryPincode.set(pin); this.resultPage.set(1);
  }

  stockLabel(product: Parameters<CartSyncStore['availability']>[0]): string {
    const status = this.store.availability(product);
    if (status === 'unavailable') return product.available === false ? 'Unavailable in catalogue' : `Not available at this location · ${this.store.deliveryPincode()}`;
    if (status === 'available') return `Recently observed in stock · ${this.store.deliveryPincode()}`;
    return `Availability not verified · ${this.store.deliveryPincode()}`;
  }

  readonly filteredProducts = computed(() => {
    const term = this.query().trim().toLowerCase();
    const matches = this.browseProducts().filter((product) => {
      if (this.stockFilter() !== 'all' && this.store.availability(product) !== this.stockFilter()) return false;
      if (this.selectedSubcategory() && product.subcategory !== this.selectedSubcategory()) return false;
      const categoryMatch =
        this.selectedCategory() === 'All items' || product.category === this.selectedCategory();
      const textMatch =
        !term ||
        `${product.name} ${product.brand} ${product.category} ${product.subcategory ?? ''} ${product.pack}`
          .toLowerCase()
          .includes(term);
      return categoryMatch && textMatch;
    });
    const sorted = matches.sort((a, b) => {
      if (this.sort() === 'price-low') return a.pricePaise - b.pricePaise;
      if (this.sort() === 'price-high') return b.pricePaise - a.pricePaise;
      if (this.sort() === 'name') return a.name.localeCompare(b.name);
      return Number(!a.imageUrl) - Number(!b.imageUrl) || a.name.localeCompare(b.name);
    });
    if (this.sort() !== 'featured' || this.selectedCategory() !== 'All items') return sorted;
    // Interleave departments so a large snacks category cannot bury the rest.
    const groups = new Map<string, typeof sorted>();
    for (const item of sorted) { const group = groups.get(item.category) ?? []; group.push(item); groups.set(item.category, group); }
    const featured: typeof sorted = [];
    for (let i = 0; featured.length < sorted.length; i++) for (const group of groups.values()) if (group[i]) featured.push(group[i]);
    return featured;
  });

  readonly pageCount = computed(() =>
    Math.max(1, Math.ceil(this.filteredProducts().length / this.pageSize())),
  );
  readonly currentPage = computed(() => Math.min(this.resultPage(), this.pageCount()));
  readonly visibleProducts = computed(() =>
    this.filteredProducts().slice(
      (this.currentPage() - 1) * this.pageSize(),
      this.currentPage() * this.pageSize(),
    ),
  );

  formatMoney(paise: number): string {
    return formatRupees(paise);
  }

  discountPct(product: { pricePaise: number; mrpPaise?: number }): number {
    if (!product.mrpPaise || product.mrpPaise <= product.pricePaise) return 0;
    return Math.round(((product.mrpPaise - product.pricePaise) / product.mrpPaise) * 100);
  }

  filterCategory(category: string): void {
    this.selectedCategory.set(category);
    this.selectedSubcategory.set('');
    this.resultPage.set(1);
  }

  scrollToCatalog(): void {
    document.getElementById('catalog-products')?.scrollIntoView?.({ block: 'start' });
  }

  search(value: string): void {
    this.query.set(value);
    this.resultPage.set(1);
  }

  changeSort(value: string): void {
    this.sort.set(value);
    this.resultPage.set(1);
  }

  imageFailed(id: string): void {
    this.failedImages.update((ids) => new Set([...ids, id]));
  }
}
