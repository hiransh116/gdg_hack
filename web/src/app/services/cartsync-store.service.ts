import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { AccountService } from '../account.service';
import { firebaseEmulators } from '../firebase.config';
import {
  AppNotification,
  CatalogItem,
  DEMO_ESTIMATED_FEE_PAISE,
  DEMO_THRESHOLD_PAISE,
  DemoLedgerEntry,
  GroupOrder,
  LobbyPool,
  MAX_CART_LINES,
  MergedLineItem,
  PickupPoint,
  formatRupees,
  haversineMeters,
  toMillis,
} from '../models/cartsync.models';

export interface LandmarkOption {
  id: string;
  label: string;
  city: string;
  lat: number;
  lng: number;
}

export const CAMPUS_LANDMARKS: LandmarkOption[] = [
  { id: 'indore', label: 'Indore · Central / Campus Area', city: 'Indore', lat: 22.5204, lng: 75.9207 },
  { id: 'bengaluru', label: 'Bengaluru · Indiranagar / Koramangala', city: 'Bengaluru', lat: 12.9716, lng: 77.6412 },
  { id: 'mumbai', label: 'Mumbai · Powai / Bandra', city: 'Mumbai', lat: 19.1197, lng: 72.9051 },
  { id: 'delhi', label: 'Delhi NCR · Hauz Khas / Gurugram', city: 'Delhi NCR', lat: 28.5433, lng: 77.2066 },
  { id: 'hyderabad', label: 'Hyderabad · Banjara Hills / Madhapur', city: 'Hyderabad', lat: 17.4156, lng: 78.4488 },
  { id: 'pune', label: 'Pune · Kothrud / Viman Nagar', city: 'Pune', lat: 18.5204, lng: 73.8567 },
  { id: 'chennai', label: 'Chennai · Adyar / T. Nagar', city: 'Chennai', lat: 13.0012, lng: 80.2565 },
  { id: 'kaithal', label: 'Kaithal · Sector 19 / City Center', city: 'Kaithal', lat: 29.8015, lng: 76.3996 },
];

const DEFAULT_POINT_COORDS: Record<string, { lat: number; lng: number }> = {
  library: { lat: 22.5204, lng: 75.9207 },
  'main-gate': { lat: 22.5179, lng: 75.9182 },
  hostels: { lat: 22.5256, lng: 75.9248 },
  pod: { lat: 22.5221, lng: 75.9234 },
  'indiranagar-metro': { lat: 12.9784, lng: 77.6408 },
  'koramangala-bdao': { lat: 12.9352, lng: 77.6245 },
  'powai-hiranandani': { lat: 19.1197, lng: 72.9051 },
  'hauz-khas-metro': { lat: 28.5433, lng: 77.2066 },
  'cyber-hub-dlf': { lat: 28.4950, lng: 77.0895 },
  'banjara-gvk': { lat: 17.4156, lng: 78.4488 },
  'kothrud-metro': { lat: 18.5089, lng: 73.8075 },
  'adyar-signal': { lat: 13.0012, lng: 80.2565 },
};

@Injectable({ providedIn: 'root' })
export class CartSyncStore {
  readonly account = inject(AccountService);
  private readonly destroyRef = inject(DestroyRef);

  readonly now = signal(Date.now());
  readonly toast = signal('');
  private toastTimer: number | null = null;
  private readonly pendingDeltas = signal<Record<string, number>>({});
  private cartQueue: Promise<void> = Promise.resolve();

  // Hyperlocal preferences (kept client-side; never leaked to public lobby docs)
  readonly selectedLandmark = signal<LandmarkOption>(CAMPUS_LANDMARKS[0]);
  readonly customLocationLabel = signal<string | null>(null);
  readonly gpsCoords = signal<{ lat: number; lng: number } | null>(null);
  readonly gpsStatus = signal<'idle' | 'granted' | 'denied'>('idle');
  readonly maxWalkM = signal(1000);
  readonly maxWaitMinutes = signal(30);
  readonly locationLookupBusy = signal(false);

  // Notifications
  readonly notifications = signal<AppNotification[]>([
    {
      id: 'welcome',
      title: 'Demo mode active',
      detail: 'Carts, pickup pools, and wallet credits are simulated for HackSync 2.0.',
      time: 'Just now',
      read: false,
    },
  ]);
  readonly unreadCount = computed(() => this.notifications().filter((n) => !n.read).length);

  // Simulated demo wallet ledger (500.00 INR initial demo credit)
  readonly ledger = signal<DemoLedgerEntry[]>([
    {
      id: 'init-demo',
      type: 'TOPUP_DEMO',
      amountPaise: 50000,
      label: 'Initial HackSync demo credit',
      createdAt: Date.now(),
    },
  ]);

  readonly walletBalancePaise = computed(() =>
    this.ledger().reduce((sum, entry) => sum + entry.amountPaise, 0),
  );

  constructor() {
    const interval = window.setInterval(() => this.now.set(Date.now()), 15_000);
    this.destroyRef.onDestroy(() => {
      window.clearInterval(interval);
      if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    });
  }

  readonly products = computed<CatalogItem[]>(() =>
    (this.account.catalog() ?? []).map((item: CatalogItem) => ({
      ...item,
      brand: item.brand ?? '',
      category: item.category ?? 'Essentials',
      pack: item.pack ?? '',
      pricePaise: Number(item.pricePaise ?? 0),
    })),
  );

  readonly productMap = computed(() => {
    const map = new Map<string, CatalogItem>();
    for (const p of this.products()) map.set(p.id, p);
    return map;
  });

  readonly cart = computed<Record<string, number>>(() => {
    const base = this.account.savedCart() ?? {};
    const pending = this.pendingDeltas();
    const merged: Record<string, number> = { ...base };
    for (const [id, delta] of Object.entries(pending)) {
      const next = (merged[id] ?? 0) + delta;
      if (next <= 0) delete merged[id];
      else merged[id] = next;
    }
    return merged;
  });
  readonly cartLinesCount = computed(() => Object.keys(this.cart()).length);
  readonly cartFull = computed(() => this.cartLinesCount() >= MAX_CART_LINES);
  readonly cartCount = computed(() =>
    Object.values(this.cart()).reduce((sum, qty) => sum + qty, 0),
  );

  readonly cartItems = computed(() =>
    this.products()
      .filter((p) => (this.cart()[p.id] ?? 0) > 0)
      .map((p) => ({
        ...p,
        qty: this.cart()[p.id],
        lineTotalPaise: p.pricePaise * this.cart()[p.id],
      })),
  );

  readonly cartSubtotalPaise = computed(() =>
    this.cartItems().reduce((sum, item) => sum + item.lineTotalPaise, 0),
  );

  readonly orders = computed<GroupOrder[]>(() => (this.account.orders() ?? []) as GroupOrder[]);
  readonly activePoolId = computed(() => this.account.activeGroupId?.() ?? this.activeOrder()?.id ?? null);
  readonly activeOrder = computed(() => {
    const groupId = this.account.activeGroupId?.() ?? null;
    if (groupId) {
      return this.orders().find((o) => o.id === groupId) ?? null;
    }
    const current = this.now();
    return (
      this.orders().find((o) => {
        if (o.state === 'COMPLETED' || o.state === 'CANCELLED') return false;
        const exp = toMillis(o.expiresAt);
        return o.state !== 'OPEN' || exp === null || exp > current;
      }) ?? null
    );
  });
  readonly cartLocked = computed(() => {
    const groupId = this.account.activeGroupId?.() ?? null;
    return Boolean(groupId) || this.activeOrder() !== null;
  });

  readonly pickupPoints = computed<PickupPoint[]>(() =>
    (this.account.pickupPoints() ?? []).map((pt: PickupPoint) => {
      const fallback = DEFAULT_POINT_COORDS[pt.id];
      return {
        ...pt,
        lat: pt.lat ?? fallback?.lat,
        lng: pt.lng ?? fallback?.lng,
      };
    }),
  );

  readonly effectiveOrigin = computed(() => this.gpsCoords() ?? this.selectedLandmark());
  readonly areaDisplayLabel = computed(
    () => this.customLocationLabel() || this.selectedLandmark().label,
  );
  readonly nearestPickupPoints = computed(() => {
    return [...this.pickupPoints()].sort((a, b) => {
      const da = this.distanceToPickupPoint(a.id) ?? Number.MAX_SAFE_INTEGER;
      const db = this.distanceToPickupPoint(b.id) ?? Number.MAX_SAFE_INTEGER;
      return da - db;
    });
  });

  distanceToPickupPoint(pickupPointId: string): number | null {
    const origin = this.effectiveOrigin();
    const point = this.pickupPoints().find((p) => p.id === pickupPointId);
    if (!point?.lat || !point?.lng) return null;
    return haversineMeters(origin.lat, origin.lng, point.lat, point.lng);
  }

  readonly openPools = computed(() => {
    const current = this.now();
    const maxWalk = this.maxWalkM();
    const joined = this.account.memberships() ?? [];

    return ((this.account.lobby() ?? []) as LobbyPool[])
      .filter((pool) => {
        if (pool.state !== 'OPEN') return false;
        const exp = toMillis(pool.expiresAt);
        return exp === null || exp > current;
      })
      .map((pool) => {
        const exp = toMillis(pool.expiresAt);
        const minsLeft = exp ? Math.max(1, Math.ceil((exp - current) / 60_000)) : 30;
        const distM = this.distanceToPickupPoint(pool.pickupPointId);
        const withinWalk = distM === null || distM <= maxWalk;
        const thresholdPct = Math.min(
          100,
          Math.round(((pool.subtotalPaise ?? 0) / DEMO_THRESHOLD_PAISE) * 100),
        );
        const estimatedSharePaise = Math.round(
          DEMO_ESTIMATED_FEE_PAISE / Math.max(1, pool.members + (joined.includes(pool.id) ? 0 : 1)),
        );
        return {
          ...pool,
          minsLeft,
          distM,
          withinWalk,
          thresholdPct,
          estimatedSharePaise,
          joined: joined.includes(pool.id),
        };
      })
      .sort((a, b) => a.minsLeft - b.minsLeft);
  });

  readonly totalSavingsPaise = computed(() => {
    const completed = this.orders().filter((o) => o.state === 'COMPLETED');
    return completed.reduce((sum, order) => {
      const members = Math.max(1, order.memberIds?.length ?? 1);
      if (members <= 1) return sum;
      const separateCost = DEMO_ESTIMATED_FEE_PAISE;
      const pooledShare = Math.round(DEMO_ESTIMATED_FEE_PAISE / members);
      return sum + Math.max(0, separateCost - pooledShare);
    }, 0);
  });

  quantity(productId: string): number {
    return this.cart()[productId] ?? 0;
  }

  mergedItemsForOrder(order: GroupOrder): MergedLineItem[] {
    const totals = new Map<string, number>();
    for (const memberCart of Object.values(order.memberCarts ?? {})) {
      for (const [productId, qty] of Object.entries(memberCart.items ?? {})) {
        totals.set(productId, (totals.get(productId) ?? 0) + qty);
      }
    }
    const map = this.productMap();
    return Array.from(totals.entries()).map(([productId, totalQty]) => {
      const product = map.get(productId);
      const unitPricePaise = product?.pricePaise ?? 0;
      return {
        productId,
        name: product?.name ?? productId,
        pack: product?.pack ?? '',
        category: product?.category ?? 'Item',
        unitPricePaise,
        totalQty,
        lineTotalPaise: unitPricePaise * totalQty,
      };
    });
  }

  pickupLabel(pickupPointId: string): string {
    return (
      this.pickupPoints().find((p) => p.id === pickupPointId)?.label ??
      pickupPointId ??
      'Public pickup point'
    );
  }

  async addProduct(productId: string): Promise<void> {
    if (this.productMap().get(productId)?.available === false) {
      this.account.error.set('This product is unavailable. You can remove it from your cart.');
      return;
    }
    if (this.cartLocked()) {
      const msg = 'Leave or complete your active pool before editing your cart.';
      this.account.error.set(msg);
      this.showToast(msg);
      return;
    }
    if (this.quantity(productId) === 0 && this.cartFull()) {
      const msg = `Demo carts support up to ${MAX_CART_LINES} different products. Remove one first.`;
      this.account.error.set(msg);
      this.showToast(msg);
      return;
    }
    await this.enqueueCartDelta(productId, 1, 'Added to cart');
  }

  async decrementProduct(productId: string): Promise<void> {
    if (this.cartLocked()) {
      const msg = 'Leave or complete your active pool before editing your cart.';
      this.account.error.set(msg);
      this.showToast(msg);
      return;
    }
    if (this.quantity(productId) <= 0) return;
    await this.enqueueCartDelta(productId, -1, 'Cart updated');
  }

  private enqueueCartDelta(productId: string, delta: 1 | -1, message: string): Promise<void> {
    // Update UI immediately (optimistic) and serialize Firestore writes in background.
    this.pendingDeltas.update((curr) => ({ ...curr, [productId]: (curr[productId] ?? 0) + delta }));
    this.account.error.set('');
    this.showToast(message);

    const task = this.cartQueue.then(async () => {
      try {
        await this.account.call('changeCart', { productId, delta, requestId: crypto.randomUUID() });
      } catch (error) {
        this.account.error.set(error instanceof Error ? error.message : 'Could not save. Please retry.');
      } finally {
        this.pendingDeltas.update((curr) => {
          const next = { ...curr };
          const remaining = (next[productId] ?? 0) - delta;
          if (remaining === 0) delete next[productId];
          else next[productId] = remaining;
          return next;
        });
      }
    });
    this.cartQueue = task.catch(() => {});
    return task;
  }

  setMaxWalkM(meters: number): void {
    this.maxWalkM.set(Math.min(5000, Math.max(100, meters)));
  }

  setCustomCoords(lat: number, lng: number, label?: string): void {
    this.gpsCoords.set({ lat, lng });
    this.customLocationLabel.set(label ?? `Pinned (${lat.toFixed(3)}, ${lng.toFixed(3)})`);
    this.gpsStatus.set('granted');
  }

  pickupPinFor(poolId: string, memberId: string): string {
    const input = `${poolId}:${memberId}`;
    let hash = 2166136261;
    for (let i = 0; i < input.length; i++) {
      hash ^= input.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return String(1000 + (Math.abs(hash) % 9000));
  }

  async searchIndiaLocation(queryText: string): Promise<boolean> {
    const q = queryText.trim();
    if (!q) return false;
    this.locationLookupBusy.set(true);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&limit=1&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error('Location search failed.');
      const data = (await res.json()) as { lat: string; lon: string; display_name: string }[];
      if (!data.length) {
        this.showToast('No matching location found in India. Try a city or pincode.');
        return false;
      }
      const hit = data[0];
      const lat = Number(hit.lat);
      const lng = Number(hit.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
      this.gpsCoords.set({ lat, lng });
      this.customLocationLabel.set(hit.display_name.split(',').slice(0, 2).join(', '));
      this.gpsStatus.set('granted');
      this.showToast(`Location set to ${this.customLocationLabel()}`);
      return true;
    } catch {
      this.showToast('Could not look up location right now. Pick a region preset or use GPS.');
      return false;
    } finally {
      this.locationLookupBusy.set(false);
    }
  }

  async callAiCallable<T>(name: string, payload: unknown): Promise<T | null> {
    if (!firebaseEmulators.functions) return null;
    try {
      return (await this.account.call(name, payload)) as T;
    } catch {
      return null;
    }
  }

  async createPoolAtSelectedLocation(customLabel?: string): Promise<string | null> {
    if (this.cartCount() === 0) {
      this.account.error.set('Add at least one item to your cart before hosting a pool.');
      return null;
    }
    if (this.activeOrder()) {
      this.account.error.set('You already have an active pool order.');
      return null;
    }
    const { lat, lng } = this.effectiveOrigin();
    const label = (customLabel?.trim() || this.areaDisplayLabel()).slice(0, 100);
    const pickupPointId = `pin-${crypto.randomUUID().slice(0, 12)}`;
    const ok = await this.perform(
      'createPickupPoint',
      { pickupPointId, label, lat, lng },
      'Pickup spot pinned',
    );
    if (!ok) return null;
    return this.createPool(pickupPointId);
  }

  async createPool(pickupPointId: string): Promise<string | null> {
    if (this.cartCount() === 0) {
      this.account.error.set('Add at least one item to your cart before hosting a pool.');
      return null;
    }
    if (this.activeOrder()) {
      this.account.error.set('You already have an active pool order.');
      return null;
    }
    const poolId = crypto.randomUUID();
    const ok = await this.perform(
      'createPool',
      { pickupPointId, requestId: poolId },
      'Pickup pool created',
    );
    if (!ok) return null;
    // Cloud Functions createPool creates an empty group, whereas Spark createPool joins the host.
    if (firebaseEmulators.functions) {
      await this.perform('joinPool', { poolId }, 'Pickup pool created & joined');
    }
    this.recordDemoHold(poolId, this.cartSubtotalPaise());
    this.pushNotification('Pool created', `Hosting at ${this.pickupLabel(pickupPointId)}.`);
    return poolId;
  }

  async joinPool(poolId: string): Promise<boolean> {
    if (this.cartCount() === 0) {
      this.account.error.set('Add items to your cart before joining a pool.');
      return false;
    }
    if (this.activeOrder() && this.activeOrder()!.id !== poolId) {
      this.account.error.set('Leave or complete your current pool before joining another.');
      return false;
    }
    const ok = await this.perform('joinPool', { poolId }, 'Joined pickup pool');
    if (ok) {
      this.recordDemoHold(poolId, this.cartSubtotalPaise());
      this.pushNotification('Joined pool', 'Your cart is now locked into the pickup pool.');
    }
    return ok;
  }

  async leavePool(poolId: string): Promise<boolean> {
    const ok = await this.perform('leavePool', { poolId }, 'Left pickup pool');
    if (ok) {
      this.recordDemoRefund(poolId);
      this.pushNotification('Left pool', 'Any simulated hold for this pool was released.');
    }
    return ok;
  }

  async updateOrderStatus(poolId: string, state: string): Promise<boolean> {
    const labelMap: Record<string, string> = {
      ORDERED: 'Order marked as placed',
      READY: 'Order marked ready for pickup',
      COMPLETED: 'Order completed',
    };
    const ok = await this.perform('updateOrderStatus', { poolId, state }, labelMap[state] ?? 'Order updated');
    if (ok) {
      if (state === 'COMPLETED') {
        this.recordDemoSettlement(poolId);
      }
      this.pushNotification(`Order ${state}`, labelMap[state] ?? `Pool moved to ${state}.`);
    }
    return ok;
  }

  async confirmPickup(poolId: string, memberId: string): Promise<boolean> {
    return this.perform('confirmPickup', { poolId, memberId }, 'Pickup confirmed');
  }

  topUpDemoWallet(amountPaise = 20000): void {
    this.ledger.update((entries) => [
      {
        id: `topup-${crypto.randomUUID()}`,
        type: 'TOPUP_DEMO',
        amountPaise,
        label: 'Added simulated demo credits',
        createdAt: Date.now(),
      },
      ...entries,
    ]);
    this.showToast(`Added ${formatRupees(amountPaise)} demo credits`);
  }

  private recordDemoHold(poolId: string, amountPaise: number): void {
    if (amountPaise <= 0) return;
    if (this.ledger().some((e) => e.poolId === poolId && e.type === 'HOLD')) return;
    this.ledger.update((entries) => [
      {
        id: `hold-${poolId}`,
        type: 'HOLD',
        amountPaise: -amountPaise,
        label: 'Simulated pool hold',
        poolId,
        createdAt: Date.now(),
      },
      ...entries,
    ]);
  }

  private recordDemoRefund(poolId: string): void {
    const hold = this.ledger().find((e) => e.poolId === poolId && e.type === 'HOLD');
    if (!hold) return;
    if (this.ledger().some((e) => e.poolId === poolId && e.type === 'REFUND')) return;
    this.ledger.update((entries) => [
      {
        id: `refund-${poolId}`,
        type: 'REFUND',
        amountPaise: Math.abs(hold.amountPaise),
        label: 'Simulated hold released',
        poolId,
        createdAt: Date.now(),
      },
      ...entries,
    ]);
  }

  private recordDemoSettlement(poolId: string): void {
    if (this.ledger().some((e) => e.poolId === poolId && e.type === 'SETTLEMENT')) return;
    this.ledger.update((entries) => [
      {
        id: `settle-${poolId}`,
        type: 'SETTLEMENT',
        amountPaise: 0,
        label: 'Pool pickup settled (demo)',
        poolId,
        createdAt: Date.now(),
      },
      ...entries,
    ]);
  }

  requestBrowserLocation(): void {
    if (!navigator.geolocation) {
      this.gpsStatus.set('denied');
      this.showToast('Geolocation unavailable — pick a campus landmark instead.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.gpsCoords.set({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        this.customLocationLabel.set('Live GPS location');
        this.gpsStatus.set('granted');
        this.showToast('Temporary live location set for distance estimates');
      },
      () => {
        this.gpsStatus.set('denied');
        this.showToast('Location permission denied — using selected region.');
      },
      { timeout: 6000 },
    );
  }

  selectLandmark(id: string): void {
    const found = CAMPUS_LANDMARKS.find((l) => l.id === id);
    if (found) {
      this.selectedLandmark.set(found);
      this.gpsCoords.set(null);
      this.customLocationLabel.set(null);
      this.gpsStatus.set('idle');
    }
  }

  markAllNotificationsRead(): void {
    this.notifications.update((list) => list.map((n) => ({ ...n, read: true })));
  }

  pushNotification(title: string, detail: string): void {
    this.notifications.update((list) => [
      {
        id: crypto.randomUUID(),
        title,
        detail,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        read: false,
      },
      ...list.slice(0, 14),
    ]);
  }

  async perform(name: string, data: unknown, message: string): Promise<boolean> {
    if (this.account.busy()) return false;
    this.account.busy.set(true);
    this.account.error.set('');
    try {
      await this.account.call(name, data);
      this.showToast(message);
      return true;
    } catch (error) {
      this.account.error.set(error instanceof Error ? error.message : 'Could not save. Please retry.');
      return false;
    } finally {
      this.account.busy.set(false);
    }
  }

  showToast(message: string): void {
    this.toast.set(message);
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      if (this.toast() === message) this.toast.set('');
    }, 2600);
  }
}
