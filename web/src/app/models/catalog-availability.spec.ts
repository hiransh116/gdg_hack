import { catalogAvailability, STOCK_MAX_AGE_MS } from './catalog-availability';
import type { CatalogItem } from './cartsync.models';

describe('location-scoped catalog observations', () => {
  const now = Date.parse('2026-12-31T10:00:00Z');
  const item: CatalogItem = { id: 'milk', name: 'Milk', brand: '', pack: '500 ml', pricePaise: 3500, category: 'Dairy', regionalStock: { '136027': { status: 'unavailable', observedAt: new Date(now).toISOString(), sourceUrl: 'https://blinkit.com' } } };
  it('uses only the exact selected PIN and expires old checks', () => {
    expect(catalogAvailability(item, '136027', now)).toBe('unavailable');
    expect(catalogAvailability(item, '110001', now)).toBe('unknown');
    expect(catalogAvailability(item, '136027', now + STOCK_MAX_AGE_MS + 1)).toBe('unknown');
    expect(catalogAvailability(item, '136027', now - 1)).toBe('unknown');
    expect(catalogAvailability(item, '000000', now)).toBe('unknown');
  });
  it('does not turn missing stock information into a sold-out claim', () => {
    expect(catalogAvailability({ id: 'other' } as CatalogItem, '136027', now)).toBe('unknown');
    expect(catalogAvailability({ ...item, available: false }, '110001', now)).toBe('unavailable');
  });
});
