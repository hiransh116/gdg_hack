import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { photo } from './import-blinkit-reference.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const key = p => `${p.name}|${p.pack}`.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const aliases = {
  'Cold Drinks & Juices': 'Drinks & Juices', 'Tea & Coffee': 'Tea, Coffee & Milk Drinks',
  'Rice, Atta & Dal': 'Atta, Rice & Dal', 'Breakfast & Cereals': 'Dry Fruits & Cereals',
  'Stationery': 'Stationery & Games', 'Nuts & Trail Mix': 'Dry Fruits & Cereals',
  'Chips & Wafers': 'Chips & Namkeen', 'Namkeen & Mixtures': 'Chips & Namkeen',
  'Makhana & Roasted Snacks': 'Chips & Namkeen', 'Popcorn': 'Chips & Namkeen', 'Papad & Fryums': 'Chips & Namkeen',
  'Cooking Pastes & Mixes': 'Oil, Ghee & Masala', 'Salt, Sugar & Baking': 'Oil, Ghee & Masala',
};
const department = name => aliases[name] ?? name;

export function mergeRegionalCatalog(existing, snapshot) {
  if (!/^[1-9]\d{5}$/.test(snapshot.pincode) || !Array.isArray(snapshot.observations)) throw new Error('Invalid snapshot');
  const catalog = structuredClone(existing).map(p => ({ ...p, category: department(p.category),
    ...(department(p.category) !== p.category && !p.subcategory ? { subcategory: p.category } : {}),
  }));
  const byId = new Map(catalog.map(p => [p.id, p]));
  const byName = new Map(catalog.map(p => [key(p), p]));
  const report = { pincode: snapshot.pincode, observations: snapshot.observations.length, added: 0, updated: 0, skipped: 0, total: 0, categories: {} };
  const touched = new Set();
  for (const row of snapshot.observations) {
    let source;
    try { source = new URL(row.sourceUrl); } catch { report.skipped++; continue; }
    const id = `bl-${row.sourceProductId}`;
    const match = byId.get(id) ?? byName.get(key(row));
    const image = photo(row.imageUrl) ?? (match && key(match) === key(row) ? photo(match.imageUrl) : null);
    if (!/^bl-\d+$/.test(id) || !row.name || !row.pack || !row.category || !image
      || source.protocol !== 'https:' || source.hostname !== 'blinkit.com'
      || row.pincode !== snapshot.pincode || !Number.isFinite(Date.parse(row.observedAt))
      || !Number.isSafeInteger(row.pricePaise) || row.pricePaise <= 0
      || (row.mrpPaise != null && (!Number.isSafeInteger(row.mrpPaise) || row.mrpPaise < row.pricePaise))
      || (match && key(match) !== key(row))) { report.skipped++; continue; }
    const product = match ?? { id, brand: '', available: true, priceType: 'reference', merchantId: 'demo-store' };
    Object.assign(product, { name: row.name, pack: row.pack, category: department(row.category), pricePaise: row.pricePaise,
      mrpPaise: row.mrpPaise ?? row.pricePaise, imageUrl: image.imageUrl, sourceProductId: row.sourceProductId,
      sourceUrl: row.sourceUrl, sourceType: 'public-listing', observedAt: row.observedAt, referenceArea: `Kaithal ${snapshot.pincode}` });
    if (typeof row.subcategory === 'string' && row.subcategory.trim() && row.subcategory.length <= 100) product.subcategory = row.subcategory.trim();
    if (['available', 'unavailable'].includes(row.stockStatus)) {
      product.regionalStock = { ...product.regionalStock, [snapshot.pincode]: {
        status: row.stockStatus, observedAt: row.observedAt, sourceUrl: row.sourceUrl,
      } };
    }
    if (!match) { catalog.push(product); byId.set(id, product); byName.set(key(product), product); report.added++; }
    else if (!touched.has(product.id)) report.updated++;
    touched.add(product.id);
  }
  report.total = catalog.length;
  for (const p of catalog) report.categories[p.category] = (report.categories[p.category] ?? 0) + 1;
  return { catalog, report };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const catalogPath = resolve(root, 'data/catalog-reference.json');
  const expanded = process.argv.includes('--expanded');
  const snapshot = JSON.parse(await readFile(resolve(root, expanded ? 'data/catalog-expanded-136027-snapshot.json' : 'data/catalog-kaithal-136027-snapshot.json'), 'utf8'));
  const { catalog, report } = mergeRegionalCatalog(JSON.parse(await readFile(catalogPath, 'utf8')), snapshot);
  await writeFile(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
  await writeFile(resolve(root, expanded ? 'data/catalog-expanded-import-report.json' : 'data/catalog-regional-import-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(report);
}
