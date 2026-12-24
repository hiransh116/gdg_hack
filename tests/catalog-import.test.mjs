import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { paise, photo } from '../tools/import-blinkit-reference.mjs';

test('source prices retain decimal rupees and thousands separators', () => {
  assert.equal(paise('\u20b939.50'),3950);
  assert.equal(paise('\u20b91,299'),129900);
  for (const value of [null,'','39','\u20b9-10','\u20b90','\u20b910 extra']) assert.equal(paise(value),null);
});

test('only product photos on the source CDN are accepted', () => {
  const asset='/da/cms-assets/cms/product/example.png';
  assert.equal(photo('https://cdn.grofers.com'+asset)?.asset,asset);
  assert.equal(photo('https://cdn.grofers.com/cdn-cgi/image/w=1080'+asset)?.asset,asset);
  for (const url of ['http://cdn.grofers.com'+asset,'https://cdn.grofers.com.attacker.example'+asset,'https://cdn.grofers.com/assets/eta-icons/15-mins.png']) assert.equal(photo(url),null);
});

test('published reference records have unique IDs and valid source prices', async () => {
  const rows=JSON.parse(await readFile(new URL('../data/catalog-reference.json',import.meta.url),'utf8'));
  assert.ok(rows.length > 70);
  assert.equal(new Set(rows.map(p=>p.id)).size,rows.length);
  for (const row of rows) {
    assert.ok(/^bl-(?:\d+|ref-[a-f0-9]{20})$/.test(row.id));
    assert.ok(Number.isSafeInteger(row.pricePaise) && row.pricePaise > 0);
    assert.ok(row.mrpPaise == null || row.mrpPaise >= row.pricePaise);
    assert.ok(row.name && row.pack && row.category && photo(row.imageUrl));
    assert.equal(row.priceType,'reference');
    assert.ok(row.sourceType !== 'licensed-reference' || row.sourceUrl.endsWith('-products.json'));
  }
});
