import type { CatalogItem } from './cartsync.models';

export type Availability = 'available' | 'unavailable' | 'unknown';
export const STOCK_MAX_AGE_MS = 6 * 60 * 60 * 1000;

// A PIN snapshot is an observation, never a retailer delivery guarantee.
export function catalogAvailability(product: CatalogItem, pincode: string, now: number): Availability {
  if (product.available === false) return 'unavailable';
  if (!/^[1-9]\d{5}$/.test(pincode)) return 'unknown';
  const observation = product.regionalStock?.[pincode];
  if (!observation) return 'unknown';
  const age = now - Date.parse(observation.observedAt);
  if (!Number.isFinite(age) || age < 0 || age > STOCK_MAX_AGE_MS) return 'unknown';
  return observation.status === 'available' || observation.status === 'unavailable' ? observation.status : 'unknown';
}
