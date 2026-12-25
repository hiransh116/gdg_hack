import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CartSyncStore } from '../services/cartsync-store.service';
import { MAX_CART_LINES, formatRupees } from '../models/cartsync.models';

@Component({
  selector: 'app-discover-page',
  imports: [RouterLink],
  template: `
    <section class="welcome-row">
      <div>
        <p class="eyebrow"><span>✳</span> HYPERLOCAL GROUP SHOPPING ACROSS INDIA</p>
        <h1>
          Welcome, {{ store.account.user()?.displayName?.split(' ')?.[0] || 'friend' }}
          <span class="wave">✌</span>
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
        <div class="hero-kicker"><span class="sparkle">✳</span> THE NEIGHBOURHOOD PICKUP CLUB</div>
        <h2>Your list.<br />Their list. <em>One trip.</em></h2>
        <p>Join a nearby order in your city, split the delivery, and meet at a public pickup spot.</p>
        <a class="hero-button" routerLink="/pools">Find your people <span>↗</span></a>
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
        <a class="hero-button compact-btn" [routerLink]="['/groups', active.id]">View pool ↗</a>
      </div>
    }

    <section class="section-heading shop-heading">
      <div>
        <p class="eyebrow">THE GOOD STUFF</p>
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
          <span>{{ filteredProducts().length }} essentials to explore</span>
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
          Source-checked product names, packs and reference prices. Shared demo carts support up to {{ maxLines }} different products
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
                  <span class="product-emoji" aria-hidden="true">{{ product.emoji || '🛍️' }}</span>
                  <span class="photo-fallback">{{ product.brand || 'CartSync' }}</span>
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
                  @if (product.available === false) { <small>Unavailable — remove from cart to continue</small> }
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
                      [disabled]="store.cartLocked() || store.cartFull() || product.available === false"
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
                        [disabled]="store.cartLocked() || product.available === false"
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
              <button (click)="query.set(''); selectedCategory.set('All items')">Clear filters</button>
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
          Reference catalog from multiple source snapshots. Prices and stock vary by area and date; these are demo orders.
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
          <span class="tip-icon">✳</span>
          <div>
            <strong>Need help building a cart?</strong>
            <p>Ask the grounded Gemini Cart Assistant or paste your shopping list.</p>
            <a class="inline-link" routerLink="/assistant">Open AI Assistant →</a>
          </div>
        </div>
      </aside>
    </section>
  `,
})
export class DiscoverPageComponent {
  readonly store = inject(CartSyncStore);
  readonly maxLines = MAX_CART_LINES;

  readonly selectedCategory = signal<string>('All items');
  readonly query = signal('');
  readonly sort = signal('featured');
  readonly resultPage = signal(1);
  readonly pageSize = 24;
  readonly failedImages = signal<Set<string>>(new Set());

  readonly categories = computed(() => {
    const counts = new Map<string, number>();
    for (const p of this.store.products()) {
      if (p.category) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    }
    return [
      { name: 'All items', count: this.store.products().length },
      ...Array.from(counts.entries()).map(([name, count]) => ({ name, count })),
    ];
  });

  readonly filteredProducts = computed(() => {
    const term = this.query().trim().toLowerCase();
    const matches = this.store.products().filter((product) => {
      if (product.available === false && this.store.quantity(product.id) === 0) return false;
      const categoryMatch =
        this.selectedCategory() === 'All items' || product.category === this.selectedCategory();
      const textMatch =
        !term ||
        `${product.name} ${product.brand} ${product.category} ${product.pack}`
          .toLowerCase()
          .includes(term);
      return categoryMatch && textMatch;
    });
    return matches.sort((a, b) => {
      if (this.sort() === 'price-low') return a.pricePaise - b.pricePaise;
      if (this.sort() === 'price-high') return b.pricePaise - a.pricePaise;
      if (this.sort() === 'name') return a.name.localeCompare(b.name);
      return Number(!a.imageUrl) - Number(!b.imageUrl) || a.name.localeCompare(b.name);
    });
  });

  readonly pageCount = computed(() =>
    Math.max(1, Math.ceil(this.filteredProducts().length / this.pageSize)),
  );
  readonly currentPage = computed(() => Math.min(this.resultPage(), this.pageCount()));
  readonly visibleProducts = computed(() =>
    this.filteredProducts().slice(
      (this.currentPage() - 1) * this.pageSize,
      this.currentPage() * this.pageSize,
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
    this.resultPage.set(1);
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
