import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { CartSyncStore } from '../services/cartsync-store.service';
import {
  DEMO_ESTIMATED_FEE_PAISE,
  DEMO_THRESHOLD_PAISE,
  MAX_CART_LINES,
  formatRupees,
} from '../models/cartsync.models';

@Component({
  selector: 'app-cart-page',
  imports: [RouterLink],
  template: `
    <section class="subpage">
      <div class="subpage-intro subpage-hero-card">
        <div class="eyebrow-pill">CART &amp; POOL QUOTE</div>
        <h1>Your shopping cart</h1>
        <p>Review items, check reference totals against the demo pool threshold, and join or host a pickup pool.</p>
      </div>

      @if (store.activeOrder(); as active) {
        <div class="locked-banner" role="status">
          <div>
            <strong>Your cart is locked inside an active pool ({{ active.state }})</strong>
            <small>Pickup at {{ store.pickupLabel(active.pickupPointId) }}. Complete or leave the pool to edit items.</small>
          </div>
          <a class="hero-button compact-btn" [routerLink]="['/groups', active.id]">Open pool order ↗</a>
        </div>
      }

      @if (store.cartItems().length === 0) {
        <div class="order-empty rich-empty">
          <div class="empty-badge-ring" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/>
              <line x1="3" y1="6" x2="21" y2="6"/>
              <path d="M16 10a4 4 0 0 1-8 0"/>
            </svg>
          </div>
          <h2>Your cart is empty.</h2>
          <p>Browse the reference catalog or use the AI Cart Assistant to build your list.</p>
          <div class="empty-actions">
            <a class="hero-button" routerLink="/discover">Browse catalog ↗</a>
            <a class="secondary-button" routerLink="/assistant">Try AI Assistant</a>
          </div>
        </div>
      } @else {
        <div class="cart-grid">
          <div class="cart-panel">
            <div class="panel-head-row">
              <h2>Items ({{ store.cartLinesCount() }}/{{ maxLines }} lines)</h2>
              <a class="inline-link" routerLink="/discover">+ Add more items</a>
            </div>

            <div class="cart-items-list">
              @for (item of store.cartItems(); track item.id) {
              
<article class="cart-item-row">
  <div class="cart-product-image">
    @if (item.imageUrl) {
      <img
        [src]="item.imageUrl"
        [alt]="item.name"
        loading="lazy"
        (error)="item.imageUrl = ''"
      />
    } @else {
      <span>🛍️</span>
    }
  </div>

  <div class="cart-item-info">

                    <strong>{{ item.name }}</strong>
                    <small>{{ item.pack }} · {{ formatMoney(item.pricePaise) }} each</small>
                    @if (store.availability(item) === 'unavailable') { <small>Unavailable at the selected catalogue location — remove or check with the retailer.</small> }
                  </div>
                  <div class="quantity-control">
                    <button
                      [disabled]="store.cartLocked()"
                      (click)="store.decrementProduct(item.id)"
                      [attr.aria-label]="'Decrease ' + item.name"
                    >
                      −
                    </button>
                    <b>{{ item.qty }}</b>
                    <button
                      (click)="store.addProduct(item.id)"
                      [attr.aria-label]="'Increase ' + item.name"
                      [disabled]="store.cartLocked() || store.availability(item) === 'unavailable'"
                    >
                      +
                    </button>
                  </div>
                  <div class="cart-item-total">{{ formatMoney(item.lineTotalPaise) }}</div>
                </article>
              }
            </div>
          </div>

          <aside class="cart-summary-panel">
            <h2>Quote & Pool Preferences</h2>

            <div class="quote-row">
              <span>Reference subtotal</span>
              <strong>{{ formatMoney(store.cartSubtotalPaise()) }}</strong>
            </div>
            <div class="quote-row">
              <span>Solo checkout fee (est.)</span>
              <span>{{ formatMoney(demoFeePaise) }}</span>
            </div>
            <div class="quote-row">
              <span>Pooled fee share (3–5 members)</span>
              <strong class="text-green">{{ formatMoney(estimatedPooledFeePaise()) }}</strong>
            </div>

            <div class="threshold-box">
              <div class="quote-row">
                <small>Pool threshold progress</small>
                <small>{{ thresholdPct() }}% of {{ formatMoney(thresholdPaise) }}</small>
              </div>
              <div class="progress-track">
                <span [style.width.%]="thresholdPct()"></span>
              </div>
              <small class="muted-note">
                @if (remainingForThreshold() > 0) {
                  Add {{ formatMoney(remainingForThreshold()) }} more (solo or pooled) to hit the demo threshold.
                } @else {
                  Threshold reached! Ready to pool and split checkout fees.
                }
              </small>
            </div>

            <div class="pref-controls">
              <label>
                <span>Max wait time: <b>{{ store.maxWaitMinutes() }} min</b></span>
                <input
                  type="range"
                  min="10"
                  max="60"
                  step="5"
                  [value]="store.maxWaitMinutes()"
                  (input)="store.maxWaitMinutes.set(+$any($event.target).value)"
                />
              </label>
              <label>
                <span>Max walking radius: <b>{{ store.maxWalkM() }} m</b></span>
                <input
                  type="range"
                  min="100"
                  max="5000"
                  step="100"
                  [value]="store.maxWalkM()"
                  (input)="store.setMaxWalkM(+$any($event.target).value)"
                />
              </label>
            </div>

            <div class="summary-actions">
              <a class="hero-button full-width" routerLink="/pools">Find or join a nearby pool ↗</a>
              <button
                class="secondary-button full-width"
                [disabled]="store.account.busy() || store.cartLocked()"
                (click)="hostAtPinned()"
              >
                Host pool at {{ store.areaDisplayLabel() }}
              </button>
              @for (point of store.nearestPickupPoints().slice(0, 2); track point.id) {
                <button
                  class="secondary-button full-width"
                  [disabled]="store.account.busy() || store.cartLocked()"
                  (click)="hostAt(point.id)"
                >
                  Host new pool at {{ point.label }}
                </button>
              }
            </div>
            <p class="catalog-disclaimer">
              Thresholds and checkout fees are configurable demo assumptions. Final fees are confirmed by the host.
            </p>
          </aside>
        </div>
      }
    </section>
  `,
})
export class CartPageComponent {
  readonly store = inject(CartSyncStore);
  private readonly router = inject(Router);

  readonly maxLines = MAX_CART_LINES;
  readonly thresholdPaise = DEMO_THRESHOLD_PAISE;
  readonly demoFeePaise = DEMO_ESTIMATED_FEE_PAISE;

  readonly thresholdPct = computed(() =>
    Math.min(100, Math.round((this.store.cartSubtotalPaise() / DEMO_THRESHOLD_PAISE) * 100)),
  );
  readonly remainingForThreshold = computed(() =>
    Math.max(0, DEMO_THRESHOLD_PAISE - this.store.cartSubtotalPaise()),
  );
  readonly estimatedPooledFeePaise = computed(() => Math.round(DEMO_ESTIMATED_FEE_PAISE / 3));

  formatMoney(paise: number): string {
    return formatRupees(paise);
  }

  async hostAtPinned(): Promise<void> {
    const poolId = await this.store.createPoolAtSelectedLocation();
    if (poolId) {
      await this.router.navigate(['/groups', poolId]);
    }
  }

  async hostAt(pickupPointId: string): Promise<void> {
    const poolId = await this.store.createPool(pickupPointId);
    if (poolId) {
      await this.router.navigate(['/groups', poolId]);
    }
  }
}
