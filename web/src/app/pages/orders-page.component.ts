import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { CartSyncStore } from '../services/cartsync-store.service';
import { DEMO_ESTIMATED_FEE_PAISE, GroupOrder, formatRupees } from '../models/cartsync.models';

interface ExtractedInvoiceDraft {
  lineDrafts: { name: string; qty: number; lineTotalPaise: number }[];
  subtotalPaise: number;
  feePaise: number;
  discountPaise: number;
  totalPaise: number;
  warnings: string[];
}

@Component({
  selector: 'app-orders-page',
  imports: [RouterLink],
  template: `
    <section class="subpage orders-page">
      <div class="subpage-intro subpage-hero-card">
        <div class="eyebrow-pill"><span>▤</span> GROUP ORDERS · PICKUP QR/PIN · HOST DASHBOARD</div>
        @if (selectedOrderId()) {
          <h1>Pool order details <span>↗</span></h1>
          <p><a class="inline-link" routerLink="/orders">← Back to all my orders</a></p>
        } @else {
          <h1>My orders <span>↗</span></h1>
          <p>Track group status in real time, inspect merged shopping lists, verify pickups with QR/PIN, and reconcile receipts.</p>
        }
      </div>

      @if (displayedOrders().length === 0) {
        <div class="order-empty rich-empty">
          <div class="empty-badge-ring">▤</div>
          <h2>Your next group pickup starts here</h2>
          <p>You haven’t joined a pickup pool yet. Combine small orders with people nearby to split delivery fees.</p>
          <div class="empty-steps-row">
            <span><b>1</b> Add items to cart</span>
            <span><b>2</b> Join or host a nearby pool</span>
            <span><b>3</b> Verify pickup with QR / PIN</span>
          </div>
          <div class="empty-actions">
            <a class="hero-button" routerLink="/pools">Browse nearby pools ↗</a>
            <a class="secondary-button" routerLink="/assistant">Build cart with AI →</a>
          </div>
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
                <span [class.active]="stepIndex(order.state) >= 0"><i>1</i> Open</span>
                <span [class.active]="stepIndex(order.state) >= 1"><i>2</i> Ordered</span>
                <span [class.active]="stepIndex(order.state) >= 2"><i>3</i> Ready</span>
                <span [class.active]="stepIndex(order.state) >= 3"><i>4</i> Completed</span>
              </div>
              @if(order.state !== 'OPEN' && order.state !== 'CANCELLED') {
                <p><a class="secondary-button" routerLink="/wallet">Receipt & direct UPI reimbursements →</a></p>
              }

              @if (order.state === 'READY' && order.memberIds.includes(uid())) {
                <div class="pickup-qr-card">
                  <svg class="qr-svg" viewBox="0 0 7 7" width="64" height="64" aria-label="Pickup verification QR">
                    @for (cell of qrMatrix(order.id, uid()); track $index) {
                      @if (cell.on) {
                        <rect [attr.x]="cell.x" [attr.y]="cell.y" width="1" height="1" fill="currentColor" />
                      }
                    }
                  </svg>
                  <div>
                    <small>YOUR PICKUP PIN</small>
                    <strong class="pickup-pin-code">{{ store.pickupPinFor(order.id, uid()) }}</strong>
                    <p class="muted-note">Share this PIN or QR with the host at {{ store.pickupLabel(order.pickupPointId) }}.</p>
                  </div>
                </div>
              }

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

              @if (order.hostId === uid() && (order.state === 'ORDERED' || order.state === 'READY')) {
                <div class="invoice-box">
                  <div class="panel-head-row">
                    <h3>Invoice extraction (Gemini AI)</h3>
                    <label class="secondary-button upload-btn">
                      <span>{{ invoiceBusy() ? 'Extracting…' : '🧾 Upload receipt image' }}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        hidden
                        [disabled]="invoiceBusy()"
                        (change)="onInvoiceSelected(order.id, $event)"
                      />
                    </label>
                  </div>
                  @if (invoiceDrafts()[order.id]; as draft) {
                    <div class="invoice-summary">
                      <ul class="merged-items">
                        @for (line of draft.lineDrafts; track $index) {
                          <li>
                            <span>{{ line.qty }}× {{ line.name }}</span>
                            <span>{{ formatMoney(line.lineTotalPaise) }}</span>
                          </li>
                        }
                      </ul>
                      <div class="quote-row">
                        <span>Subtotal / Fees / Discount</span>
                        <span>{{ formatMoney(draft.subtotalPaise) }} + {{ formatMoney(draft.feePaise) }} − {{ formatMoney(draft.discountPaise) }}</span>
                      </div>
                      <div class="quote-row">
                        <strong>Extracted Final Total</strong>
                        <strong class="text-green">{{ formatMoney(draft.totalPaise) }}</strong>
                      </div>
                      @if (draft.warnings.length) {
                        <p class="warn-tag">{{ draft.warnings.join(' · ') }}</p>
                      }
                    </div>
                  }
                </div>
              }

              <div class="members-box">
                <h3>Members &amp; pickup verification</h3>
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
                      @if (order.state === 'READY' && order.hostId === uid() && !order.collected?.[memberId]) {
                        <div class="pin-verify-controls">
                          <input
                            type="text"
                            maxlength="4"
                            placeholder="PIN"
                            aria-label="Enter member pickup PIN"
                            [value]="pinInputs()[memberId] ?? ''"
                            (input)="setPinInput(memberId, $any($event.target).value)"
                          />
                          <button
                            class="secondary-button"
                            [disabled]="store.account.busy()"
                            (click)="verifyAndConfirmPickup(order.id, memberId)"
                          >
                            Verify &amp; confirm
                          </button>
                        </div>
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

  readonly pinInputs = signal<Record<string, string>>({});
  readonly invoiceBusy = signal(false);
  readonly invoiceDrafts = signal<Record<string, ExtractedInvoiceDraft>>({});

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

  setPinInput(memberId: string, value: string): void {
    this.pinInputs.update((curr) => ({ ...curr, [memberId]: value.trim() }));
  }

  async verifyAndConfirmPickup(poolId: string, memberId: string): Promise<void> {
    const entered = (this.pinInputs()[memberId] ?? '').trim();
    const expected = this.store.pickupPinFor(poolId, memberId);
    if (entered && entered !== expected) {
      this.store.showToast('Incorrect pickup PIN. Check the member’s PIN.');
      return;
    }
    await this.store.confirmPickup(poolId, memberId);
  }

  qrMatrix(poolId: string, memberId: string): { x: number; y: number; on: boolean }[] {
    const pin = this.store.pickupPinFor(poolId, memberId);
    const seed = Number(pin) || 1234;
    const cells: { x: number; y: number; on: boolean }[] = [];
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const corner = (x < 2 && y < 2) || (x > 4 && y < 2) || (x < 2 && y > 4);
        const bit = (((seed >> ((x + y * 7) % 13)) ^ (x * 3 + y * 5)) & 1) === 1;
        cells.push({ x, y, on: corner || bit });
      }
    }
    return cells;
  }

  async onInvoiceSelected(groupId: string, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      this.store.showToast('Please choose a receipt image under 4 MB.');
      return;
    }
    this.invoiceBusy.set(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? '');
          resolve(result.includes(',') ? result.split(',')[1] : result);
        };
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });

      const remote = await this.store.callAiCallable<ExtractedInvoiceDraft>('extractInvoice', {
        groupId,
        imageBase64: base64,
        mimeType: file.type,
      });

      if (remote) {
        this.invoiceDrafts.update((d) => ({ ...d, [groupId]: remote }));
        this.store.showToast('Invoice extracted via Gemini AI');
      } else {
        const order = this.store.orders().find((o) => o.id === groupId);
        const merged = order ? this.mergedItems(order) : [];
        const subtotalPaise = merged.reduce((s, l) => s + l.lineTotalPaise, 0);
        this.invoiceDrafts.update((d) => ({
          ...d,
          [groupId]: {
            lineDrafts: merged.map((m) => ({ name: m.name, qty: m.totalQty, lineTotalPaise: m.lineTotalPaise })),
            subtotalPaise,
            feePaise: DEMO_ESTIMATED_FEE_PAISE,
            discountPaise: 0,
            totalPaise: subtotalPaise + DEMO_ESTIMATED_FEE_PAISE,
            warnings: ['Preview from pool cart (enable Cloud Functions + GEMINI_API_KEY for live receipt OCR).'],
          },
        }));
      }
    } finally {
      this.invoiceBusy.set(false);
    }
  }
}
