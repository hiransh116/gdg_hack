import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeRegionalCatalog } from '../tools/import-regional-catalog.mjs';

const row = { sourceProductId:'123', name:'Milk', pack:'500 ml', category:'Dairy', pricePaise:3500,
  imageUrl:'https://cdn.grofers.com/da/cms-assets/cms/product/milk.jpg', sourceUrl:'https://blinkit.com/cn/milk',
  pincode:'136027', observedAt:'2026-12-31T06:00:00Z', stockStatus:'available' };
const snapshot = observations => ({ pincode:'136027', observations });
test('regional imports are repeatable, preserve sold-out flags and isolate PIN observations', () => {
  const first = mergeRegionalCatalog([], snapshot([row]));
  assert.equal(first.report.added, 1);
  first.catalog[0].available = false;
  first.catalog[0].regionalStock['110001'] = { status:'unavailable', observedAt:row.observedAt, sourceUrl:row.sourceUrl };
  const second = mergeRegionalCatalog(first.catalog, snapshot([row]));
  assert.equal(second.catalog.length, 1); assert.equal(second.report.added, 0);
  assert.equal(second.catalog[0].available, false);
  assert.equal(second.catalog[0].regionalStock['110001'].status, 'unavailable');
  assert.equal(second.catalog[0].regionalStock['136027'].status, 'available');
});
test('incomplete, untrusted and mismatched variants are rejected', () => {
  const result = mergeRegionalCatalog([], snapshot([
    { ...row, imageUrl:'https://attacker.example/a.jpg' }, { ...row, pricePaise:0 },
    { ...row, mrpPaise:10 }, { ...row, pincode:'110001' }, { ...row, sourceUrl:'https://attacker.example' },
  ]));
  assert.equal(result.catalog.length, 0); assert.equal(result.report.skipped, 5);
  const existing = [{ ...row, id:'bl-123', pack:'1 l' }];
  assert.equal(mergeRegionalCatalog(existing, snapshot([row])).report.skipped, 1);
});

test('department aliases retain useful subcategories without replacing existing IDs', () => {
  const existing = [{ ...row, id:'bl-123', category:'Cold Drinks & Juices', available:false }];
  const result = mergeRegionalCatalog(existing, snapshot([{ ...row, category:'Drinks & Juices', subcategory:'Fruit Juices' }]));
  assert.equal(result.catalog[0].id, 'bl-123');
  assert.equal(result.catalog[0].category, 'Drinks & Juices');
  assert.equal(result.catalog[0].subcategory, 'Fruit Juices');
  assert.equal(result.catalog[0].available, false);
  assert.equal(result.report.added, 0);
});

test('the expanded catalog has real images and useful depth in every department', async () => {
  const { readFile } = await import('node:fs/promises');
  const catalog = JSON.parse(await readFile(new URL('../data/catalog-reference.json', import.meta.url), 'utf8'));
  const snapshot = JSON.parse(await readFile(new URL('../data/catalog-expanded-136027-snapshot.json', import.meta.url), 'utf8'));
  const counts = {};
  for (const item of catalog) counts[item.category] = (counts[item.category] ?? 0) + 1;
  assert.ok(catalog.length >= 2700);
  assert.ok(Object.keys(counts).length >= 25);
  assert.ok(Object.values(counts).every(count => count >= 15));
  assert.equal(mergeRegionalCatalog(catalog, snapshot).report.added, 0);
});
