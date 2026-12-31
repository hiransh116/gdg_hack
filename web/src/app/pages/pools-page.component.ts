import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { CAMPUS_LANDMARKS, CartSyncStore } from '../services/cartsync-store.service';
import { NearbyMapComponent } from '../components/nearby-map.component';
import { formatRupees } from '../models/cartsync.models';

@Component({
  selector: 'app-pools-page',
  imports: [RouterLink, NearbyMapComponent],
  template: `
    <section class="subpage">
      <div class="subpage-intro subpage-hero-card">
        <div class="eyebrow-pill">PAN-INDIA HYPERLOCAL DISCOVERY</div>
        <h1>Nearby pickup pools</h1>
        <p>Select any city or neighbourhood in India, use live GPS, or enter your locality/pincode to discover or host nearby pools.</p>
      </div>

      <div class="pool-filter-bar hyperlocal-bar">
        <div class="filter-group">
          <label>
            <small>REGION PRESET (INDIA)</small>
            <select
              aria-label="Select region in India"
              [value]="store.selectedLandmark().id"
              (change)="store.selectLandmark($any($event.target).value)"
            >
              @for (lm of landmarks; track lm.id) {
                <option [value]="lm.id">{{ lm.label }}</option>
              }
            </select>
          </label>
          <button type="button" class="secondary-button" (click)="store.requestBrowserLocation()">
            {{ store.gpsStatus() === 'granted' && store.customLocationLabel() === 'Live GPS location' ? 'Using Live GPS ✓' : 'Use live GPS' }}
          </button>
        </div>

        <form class="filter-group location-search-form" (submit)="onSearchLocation($event)">
          <label>
            <small>OR ENTER ANY CITY / AREA / PINCODE</small>
            <input
              type="text"
              aria-label="Enter city, area, or pincode"
              placeholder="e.g., Koramangala Bengaluru or 452001"
              [value]="locationQuery()"
              (input)="locationQuery.set($any($event.target).value)"
            />
          </label>
          <button type="submit" class="secondary-button" [disabled]="store.locationLookupBusy() || !locationQuery().trim()">
            {{ store.locationLookupBusy() ? 'Locating…' : 'Set region' }}
          </button>
        </form>

        <div class="filter-group">
          <label>
            <small>POOL RADIUS: {{ store.maxWalkM() }} m</small>
            <input
              type="range"
              aria-label="Maximum walking radius in meters"
              min="100"
              max="5000"
              step="100"
              [value]="store.maxWalkM()"
              (input)="store.setMaxWalkM(+$any($event.target).value)"
            />
          </label>
          <label class="toggle-check">
            <input
              type="checkbox"
              [checked]="onlyWithinRadius()"
              (change)="onlyWithinRadius.set($any($event.target).checked)"
            />
            <span>Filter within radius</span>
          </label>
        </div>
      </div>

      <app-nearby-map />

      <div class="host-pin-box">
        <div class="host-pin-info">
          <strong>Host a pool at your selected map location</strong>
          <small>{{ store.areaDisplayLabel() }} ({{ store.effectiveOrigin().lat.toFixed(4) }}, {{ store.effectiveOrigin().lng.toFixed(4) }})</small>
        </div>
        <div class="host-pin-controls">
          <input
            type="text"
            aria-label="Custom pickup landmark name"
            placeholder="Optional spot name (e.g. Metro Gate 2)"
            [value]="customSpotLabel()"
            (input)="customSpotLabel.set($any($event.target).value)"
          />
          <button
            class="hero-button compact-btn"
            [disabled]="store.account.busy() || store.cartCount() === 0 || store.cartLocked()"
            (click)="hostAtPinnedLocation()"
          >
            Host pool at this pin ↗
          </button>
        </div>
      </div>

      <div class="create-pool-actions">
        @for (point of store.nearestPickupPoints().slice(0, 4); track point.id) {
          <button
            class="secondary-button"
            [disabled]="store.account.busy() || store.cartCount() === 0 || store.cartLocked()"
            (click)="hostPool(point.id)"
          >
            Host at {{ point.label }}
            @if (store.distanceToPickupPoint(point.id); as dist) {
              ({{ dist }} m)
            }
          </button>
        }
        @if (store.cartCount() === 0) {
          <p>Add products to your cart first (<a routerLink="/discover">go to catalog</a>) before hosting or joining.</p>
        } @else if (store.cartLocked()) {
          <p>
            You are already in an active pool.
            @if (store.activeOrder()?.id || store.account.activeGroupId(); as activeId) {
              <a [routerLink]="['/groups', activeId]">View your active pool →</a>
            }
          </p>
        }
      </div>

      <div class="pool-list-grid">
        @for (pool of visiblePools(); track pool.id) {
          <article class="pool-list-card">
            <div class="list-map pool-lilac">
              <span class="map-grid"></span>
              <span class="map-pin">⌖</span>
              <span class="map-you">YOU · {{ store.customLocationLabel() || store.selectedLandmark().city }}</span>
              <span class="map-label">{{ pool.place }}</span>
            </div>
            <div class="list-card-content">
              <div class="pool-status">
                <i></i> OPEN · {{ pool.minsLeft }}m remaining
              </div>
              <h2>{{ pool.place }}</h2>
              <p class="list-distance">
                @if (pool.distM !== null) {
                  ~{{ pool.distM }} m straight-line estimate
                  @if (!pool.withinWalk) {
                    <span class="warn-tag">Outside {{ store.maxWalkM() }} m radius</span>
                  }
                } @else {
                  Public pickup point
                }
              </p>
              <div class="list-meta">
                <span><b>{{ pool.members }}/{{ pool.goal }}</b> people joined</span>
                <span>Pool subtotal {{ formatMoney(pool.subtotalPaise || 0) }} · ~{{ formatMoney(pool.estimatedSharePaise) }} fee share</span>
              </div>
              <div class="progress-track">
                <span [style.width.%]="(pool.members / pool.goal) * 100"></span>
              </div>
              <div class="pool-card-actions">
                <button
                  class="join-button"
                  [class.joined]="pool.joined"
                  [disabled]="pool.joined || store.account.busy() || store.cartCount() === 0 || (store.cartLocked() && !pool.joined) || pool.members >= pool.goal"
                  (click)="joinAndOpen(pool.id)"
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
                @if (pool.joined) {
                  <a class="secondary-button" [routerLink]="['/groups', pool.id]">
                    Manage · PIN {{ store.pickupPinFor(pool.id, store.account.user()?.uid || '') }}
                  </a>
                }
              </div>
            </div>
          </article>
        } @empty {
          <div class="empty-state">
            <span>⌖</span>
            <h3>No matching open pools</h3>
            <p>Try increasing your radius, switching city/region, or hosting a new pool at an approved pickup point above.</p>
          </div>
        }
      </div>

      <p class="catalog-disclaimer">
        Private coordinates never appear in public lobby documents. Straight-line Haversine distance is an estimate; confirm pickup access before joining.
      </p>
    </section>
  `,
})
export class PoolsPageComponent {
  readonly store = inject(CartSyncStore);
  private readonly router = inject(Router);

  readonly landmarks = CAMPUS_LANDMARKS;
  readonly onlyWithinRadius = signal(false);
  readonly locationQuery = signal('');
  readonly customSpotLabel = signal('');

  readonly visiblePools = computed(() =>
    this.onlyWithinRadius()
      ? this.store.openPools().filter((p) => p.withinWalk)
      : this.store.openPools(),
  );

  formatMoney(paise: number): string {
    return formatRupees(paise);
  }

  async onSearchLocation(event: Event): Promise<void> {
    event.preventDefault();
    await this.store.searchIndiaLocation(this.locationQuery());
  }

  async hostAtPinnedLocation(): Promise<void> {
    const poolId = await this.store.createPoolAtSelectedLocation(this.customSpotLabel());
    if (poolId) {
      this.customSpotLabel.set('');
      await this.router.navigate(['/groups', poolId]);
    }
  }

  async hostPool(pickupPointId: string): Promise<void> {
    const poolId = await this.store.createPool(pickupPointId);
    if (poolId) {
      await this.router.navigate(['/groups', poolId]);
    }
  }

  async joinAndOpen(poolId: string): Promise<void> {
    const ok = await this.store.joinPool(poolId);
    if (ok) {
      await this.router.navigate(['/groups', poolId]);
    }
  }
}
