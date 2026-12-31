import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { photo } from './import-blinkit-reference.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const key = p => `${p.name}|${p.pack}`.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

export function mergeRegionalCatalog(existing, snapshot) {
  if (!/^[1-9]\d{5}$/.test(snapshot.pincode) || !Array.isArray(snapshot.observations)) throw new Error('Invalid snapshot');
  const catalog = structuredClone(existing);
  const byId = new Map(catalog.map(p => [p.id, p]));
  const byName = new Map(catalog.map(p => [key(p), p]));
  const report = { pincode: snapshot.pincode, observations: snapshot.observations.length, added: 0, updated: 0, skipped: 0, total: 0 };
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
    Object.assign(product, { name: row.name, pack: row.pack, category: row.category, pricePaise: row.pricePaise,
      mrpPaise: row.mrpPaise ?? row.pricePaise, imageUrl: image.imageUrl, sourceProductId: row.sourceProductId,
      sourceUrl: row.sourceUrl, sourceType: 'public-listing', observedAt: row.observedAt, referenceArea: `Kaithal ${snapshot.pincode}` });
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
  return { catalog, report };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const catalogPath = resolve(root, 'data/catalog-reference.json');
  const snapshot = JSON.parse(await readFile(resolve(root, 'data/catalog-kaithal-136027-snapshot.json'), 'utf8'));
  const { catalog, report } = mergeRegionalCatalog(JSON.parse(await readFile(catalogPath, 'utf8')), snapshot);
  await writeFile(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
  await writeFile(resolve(root, 'data/catalog-regional-import-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(report);
}
