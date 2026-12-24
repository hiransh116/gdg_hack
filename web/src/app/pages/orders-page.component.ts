import { Component, computed, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { CartSyncStore } from '../services/cartsync-store.service';
import { DEMO_ESTIMATED_FEE_PAISE, GroupOrder, formatRupees } from '../models/cartsync.models';

@Component({
  selector: 'app-orders-page',
  imports: [RouterLink],
  template: `
    <section class="subpage orders-page">
      <div class="subpage-intro">
        <p class="eyebrow">GROUP ORDERS & HOST DASHBOARD</p>
        @if (selectedOrderId()) {
          <h1>Pool order details <span>↗</span></h1>
          <p><a class="inline-link" routerLink="/orders">← Back to all my orders</a></p>
        } @else {
          <h1>My orders <span>↗</span></h1>
          <p>Track group status, inspect merged shopping lists as host, and confirm member pickups.</p>
        }
      </div>

      @if (displayedOrders().length === 0) {
        <div class="order-empty">
          <span class="order-empty-icon">▤</span>
          <h2>Your next pickup starts here.</h2>
          <p>You haven’t joined a pickup pool yet. Add items to your cart and join or host a nearby pool.</p>
          <a class="hero-button" routerLink="/pools">Browse nearby pools ↗</a>
        </div>
      } @else {
        <div class="joined-orders">
          @for (order of displayedOrders(); track order.id) {
            <article class="order-detail-card">
              <div class="order-card-head">
                <div>
                  <span class="state-badge" [class]="'state-' + order.state.toLowerCase()">{{ order.state }}</span>
                  @if (order.hostId === uid()) {
                    <span class="host-badge">YOU ARE HOST</span>
                  }
                  <h2>{{ store.pickupLabel(order.pickupPointId) }}</h2>
                  <p class="muted-note">
                    {{ order.memberIds.length }}/{{ order.capacity }} members · Pool subtotal {{ formatMoney(order.subtotalPaise || 0) }}
                  </p>
                </div>
                <div class="joined-order-share">
                  <small>YOUR ITEM SUBTOTAL</small>
                  <strong>{{ formatMoney(mySharePaise(order)) }}</strong>
                  <small>Est. fee share: {{ formatMoney(estimatedFeeShare(order)) }}</small>
                </div>
              </div>

              <div class="lifecycle-steps" aria-label="Order progress">
                <span [class.active]="stepIndex(order.state) >= 0">1. Open</span>
                <span [class.active]="stepIndex(order.state) >= 1">2. Ordered</span>
                <span [class.active]="stepIndex(order.state) >= 2">3. Ready</span>
                <span [class.active]="stepIndex(order.state) >= 3">4. Completed</span>
              </div>

              <div class="merged-list-box">
                <h3>Merged shopping list ({{ mergedItems(order).length }} items)</h3>
                @if (mergedItems(order).length === 0) {
                  <p class="muted-note">No items recorded in this order.</p>
                } @else {
                  <ul class="merged-items">
                    @for (line of mergedItems(order); track line.productId) {
                      <li>
                        <span><b>{{ line.totalQty }}×</b> {{ line.name }} @if (line.pack) { <small>({{ line.pack }})</small> }</span>
                        <span>{{ formatMoney(line.lineTotalPaise) }}</span>
                      </li>
                    }
                  </ul>
                }
              </div>

              <div class="members-box">
                <h3>Members & pickup status</h3>
                <div class="member-rows">
                  @for (memberId of order.memberIds; track memberId; let idx = $index) {
                    <div class="member-row-item">
                      <div>
                        <strong>
                          {{ memberId === uid() ? 'You' : 'Member ' + (idx + 1) }}
                          @if (memberId === order.hostId) { (Host) }
                        </strong>
                        <small>Share: {{ formatMoney(order.memberCarts[memberId]?.subtotalPaise ?? 0) }}</small>
                      </div>
                      @if (order.state === 'READY' && order.hostId === uid()) {
                        <button
                          class="secondary-button"
                          [disabled]="store.account.busy() || order.collected?.[memberId]"
                          (click)="store.confirmPickup(order.id, memberId)"
                        >
                          {{ order.collected?.[memberId] ? 'Collected ✓' : 'Confirm pickup' }}
                        </button>
                      } @else {
                        <span class="pickup-status-pill">
                          {{ order.collected?.[memberId] ? 'Collected ✓' : order.state === 'COMPLETED' ? 'Settled' : 'Pending' }}
                        </span>
                      }
                    </div>
                  }
                </div>
              </div>

              <div class="order-actions-row">
                @if (order.state === 'OPEN') {
                  <button
                    class="secondary-button"
                    [disabled]="store.account.busy()"
                    (click)="store.leavePool(order.id)"
                  >
                    Leave pool
                  </button>
                }
                @if (order.hostId === uid()) {
                  @if (order.state === 'OPEN') {
                    <button
                      class="hero-button compact-btn"
                      [disabled]="store.account.busy()"
                      (click)="store.updateOrderStatus(order.id, 'ORDERED')"
                    >
                      Mark ordered
                    </button>
                  }
                  @if (order.state === 'ORDERED') {
                    <button
                      class="hero-button compact-btn"
                      [disabled]="store.account.busy()"
                      (click)="store.updateOrderStatus(order.id, 'READY')"
                    >
                      Mark ready for pickup
                    </button>
                  }
                  @if (order.state === 'READY') {
                    <button
                      class="hero-button compact-btn"
                      [disabled]="store.account.busy() || !allCollected(order)"
                      (click)="store.updateOrderStatus(order.id, 'COMPLETED')"
                      [title]="allCollected(order) ? 'Complete and settle order' : 'Confirm all member pickups first'"
                    >
                      Complete order
                    </button>
                  }
                }
                @if (!selectedOrderId()) {
                  <a class="inline-link" [routerLink]="['/groups', order.id]">Open detail view →</a>
                }
              </div>
            </article>
          }
        </div>
      }
    </section>
  `,
})
export class OrdersPageComponent {
  readonly store = inject(CartSyncStore);
  private readonly route = inject(ActivatedRoute);

  readonly selectedOrderId = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('id'))),
    { initialValue: null },
  );

  readonly uid = computed(() => this.store.account.user()?.uid ?? '');

  readonly displayedOrders = computed(() => {
    const id = this.selectedOrderId();
    const all = this.store.orders();
    if (!id) return all;
    return all.filter((o) => o.id === id);
  });

  formatMoney(paise: number): string {
    return formatRupees(paise);
  }

  mySharePaise(order: GroupOrder): number {
    return order.memberCarts?.[this.uid()]?.subtotalPaise ?? 0;
  }

  estimatedFeeShare(order: GroupOrder): number {
    return Math.round(DEMO_ESTIMATED_FEE_PAISE / Math.max(1, order.memberIds?.length ?? 1));
  }

  mergedItems(order: GroupOrder) {
    return this.store.mergedItemsForOrder(order);
  }

  allCollected(order: GroupOrder): boolean {
    return order.memberIds.every((id) => Boolean(order.collected?.[id]));
  }

  stepIndex(state: string): number {
    if (state === 'ORDERED') return 1;
    if (state === 'READY') return 2;
    if (state === 'COMPLETED') return 3;
    return 0;
  }
}
