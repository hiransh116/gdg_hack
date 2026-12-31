export type OrderState = 'OPEN' | 'ORDERED' | 'READY' | 'COMPLETED' | 'CANCELLED';

export interface CatalogItem {
  id: string;
  name: string;
  brand: string;
  pack: string;
  pricePaise: number;
  mrpPaise?: number;
  category: string;
  subcategory?: string;
  emoji?: string;
  color?: string;
  note?: string;
  imageUrl?: string;
  sourceUrl?: string;
  priceType?: string;
  merchantId?: string;
  available?: boolean;
  regionalStock?: Record<string, { status: 'available' | 'unavailable'; observedAt: string; sourceUrl: string }>;
}

export interface PickupPoint {
  id: string;
  label: string;
  active: boolean;
  lat?: number;
  lng?: number;
  landmark?: string;
}

export interface LobbyPool {
  id: string;
  place: string;
  pickupPointId: string;
  merchantId: string;
  members: number;
  goal: number;
  state: OrderState;
  subtotalPaise: number;
  expiresAt?: { toMillis: () => number } | number | Date;
}

export interface MemberCartSnapshot {
  items: Record<string, number>;
  subtotalPaise: number;
}

export interface GroupOrder {
  id: string;
  hostId: string;
  memberIds: string[];
  memberCarts: Record<string, MemberCartSnapshot>;
  merchantId: string;
  pickupPointId: string;
  capacity: number;
  state: OrderState;
  subtotalPaise: number;
  collected?: Record<string, boolean>;
  expiresAt?: { toMillis: () => number } | number | Date;
}

export interface MergedLineItem {
  productId: string;
  name: string;
  pack: string;
  category: string;
  unitPricePaise: number;
  totalQty: number;
  lineTotalPaise: number;
}

export interface AppNotification {
  id: string;
  title: string;
  detail: string;
  time: string;
  read: boolean;
}

export interface DemoLedgerEntry {
  id: string;
  type: 'TOPUP_DEMO' | 'HOLD' | 'REFUND' | 'SETTLEMENT';
  amountPaise: number;
  label: string;
  poolId?: string;
  createdAt: number;
}

export interface AssistantProposalLine {
  itemId: string;
  name: string;
  pack: string;
  pricePaise: number;
  qty: number;
  imageUrl?: string;
emoji?: string;
  selected: boolean;
}

export const DEMO_THRESHOLD_PAISE = 19900;
export const DEMO_ESTIMATED_FEE_PAISE = 3000;
export const MAX_CART_LINES = 6;

export function toMillis(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  if (typeof (value as { toMillis?: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  return null;
}

export function formatRupees(paise: number): string {
  const value = paise / 100;
  return Number.isInteger(value) ? `₹${value}` : `₹${value.toFixed(2)}`;
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const clamped = Math.min(1, Math.max(0, a));
  return Math.round(2 * R * Math.asin(Math.sqrt(clamped)));
}
