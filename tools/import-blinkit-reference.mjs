import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const sourceCommit = '6712d1274f5f707305bd719828708d38d0656ba0';
const repository = 'vijaypatel7/blinkit-clone';
const sourcePath = 'database/mongodb/seed/data';
const sourceDirectory = resolve(root, 'data/sources/blinkit-reference');
const sourceFiles = ['masala-products.json', 'snacks-products.json'];
const normalize = value => String(value).normalize('NFKC').toLowerCase().replace(/[‘’]/g,"'").replace(/[^a-z0-9]+/g,' ').trim();
const packKey = value => normalize(value).replace(/\b(ltr|litres?|liters?)\b/g,'l').replace(/\b(gm|grams?)\b/g,'g').replace(/\b(pieces?|pcs)\b/g,'pc').replace(/\s/g,'');

export function paise(value) {
  const match = String(value ?? '').replace(/[\u200e\u200f\u00a0]/g,'').trim().match(/^\u20b9\s*([\d,]+(?:\.\d{1,2})?)$/);
  if (!match) return null;
  const result = Math.round(Number(match[1].replaceAll(',','')) * 100);
  return Number.isSafeInteger(result) && result > 0 && result <= 10_000_000 ? result : null;
}

export function photo(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'cdn.grofers.com' || url.search || url.hash) return null;
    const asset = url.pathname.replace(/^\/cdn-cgi\/image\/[^/]+\//,'/');
    if (!/^\/(da\/cms-assets\/cms\/product(?:_videos_thumbnails)?|app\/assets\/products)\/.+\.(png|jpe?g|webp|avif)$/i.test(asset)) return null;
    return { imageUrl: `https://cdn.grofers.com/cdn-cgi/image/f=auto,fit=scale-down,q=70,metadata=none,w=450${asset}`, asset };
  } catch { return null; }
}

function categoryFor(name, sourceFile) {
  const value = name.toLowerCase();
  if (sourceFile === 'masala-products.json') {
    if (/\b(paste|marinat|gravy)\w*/.test(value)) return 'Cooking Pastes & Mixes';
    if (/\b(salt|sugar|jaggery|baking|yeast|soda)\b/.test(value)) return 'Salt, Sugar & Baking';
    return 'Oil, Ghee & Masala';
  }
  if (/\b(papad|fryums|fryum)\b/.test(value)) return 'Papad & Fryums';
  if (/\bpopcorn\b/.test(value)) return 'Popcorn';
  if (/\b(makhana|foxnuts?)\b/.test(value)) return 'Makhana & Roasted Snacks';
  if (/\b(peanuts?|cashews?|almonds?|trail mix|pistachios?)\b/.test(value)) return 'Nuts & Trail Mix';
  if (/\b(chips|wafers|crisps|nachos|puffs|puffcorn|twisteez)\b/.test(value)) return 'Chips & Wafers';
  return 'Namkeen & Mixtures';
}

function unsuitable(name) {
  return /\b(tobacco|nicotine|cigarettes?|cigars?|vapes?|hookah|gutkha|alcohol|beer|vodka|whisky|whiskey|rum|rifle|ammunition)\b/i.test(name);
}

async function downloadSources() {
  await mkdir(sourceDirectory, { recursive: true });
  for (const file of [...sourceFiles, 'LICENSE']) {
    const path = file === 'LICENSE' ? file : `${sourcePath}/${file}`;
    const response = await fetch(`https://raw.githubusercontent.com/${repository}/${sourceCommit}/${path}`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Source download failed: ${file} (${response.status})`);
    const text = await response.text();
    if (Buffer.byteLength(text) > 2_000_000) throw new Error('Unexpected source size.');
    if (file === 'LICENSE') {
      if (!text.startsWith('MIT License') || !text.includes('Vijay Patel')) throw new Error('Unexpected source license.');
    } else if (!Array.isArray(JSON.parse(text))) throw new Error('Expected source rows.');
    await writeFile(resolve(sourceDirectory,file), text);
  }
}

export async function importCatalog({ download = false } = {}) {
  if (download) await downloadSources();
  const catalogFile = resolve(root,'data/catalog-reference.json');
  const existing = JSON.parse(await readFile(catalogFile,'utf8'));
  const listings = JSON.parse(await readFile(resolve(root,'data/catalog-public-listings.json'),'utf8'));
  const catalog = [...existing];
  const names = new Set(); const assets = new Set(); const ids = new Set();
  function remember(p) {
    names.add(`${normalize(p.name)}|${packKey(p.pack)}`);
    const image = photo(p.imageUrl);
    if (image) assets.add(`${image.asset}|${packKey(p.pack)}`);
    ids.add(p.id);
  }
  existing.forEach(remember);
  const report = { sourceCommit, added: 0, duplicate: 0, rejected: 0, sourceRows: 0, total: 0, categories: {}, rejectionReasons: {}, excludedSources: ['pdf-products.json: its extraction code estimates missing prices and ratings'] };
  const reject = reason => { report.rejected++; report.rejectionReasons[reason]=(report.rejectionReasons[reason]??0)+1; };
  function add(product) {
    const image = photo(product.imageUrl);
    if (!image || !product.pack || !product.name || unsuitable(product.name)
      || product.name.length > 250 || product.pack.length > 80
      || !Number.isSafeInteger(product.pricePaise) || product.pricePaise <= 0
      || (product.mrpPaise != null && (!Number.isSafeInteger(product.mrpPaise) || product.mrpPaise < product.pricePaise))) { reject('invalid or incomplete product'); return; }
    if (ids.has(product.id) || names.has(`${normalize(product.name)}|${packKey(product.pack)}`) || assets.has(`${image.asset}|${packKey(product.pack)}`)) { report.duplicate++; return; }
    const record = { ...product, imageUrl:image.imageUrl, priceType:'reference', merchantId:'demo-store', available:true };
    catalog.push(record); remember(record); report.added++;
  }
  for (const item of listings) {
    report.sourceRows++;
    add({ ...item, id:`bl-${item.sourceProductId}`, sourceType:'public-listing', observedAt:'2026-12-24', referenceArea:'Public listing; delivery area unspecified' });
  }
  for (const file of sourceFiles) {
    const rows = JSON.parse(await readFile(resolve(sourceDirectory,file),'utf8'));
    for (const [index,row] of rows.entries()) {
      report.sourceRows++;
      const name = String(row['tw-text-300']??'').trim();
      const pack = String(row['tw-text-200']??'').trim();
      const pricePaise = paise(row['tw-text-200 (2)']);
      const mrpPaise = paise(row['tw-text-200 (3)']);
      if (!pricePaise || !name || !pack || /(?:https?:|tw-text-|\bADD\b|\bMINS\b)/.test(name)) { reject('missing source price, name or pack'); continue; }
      const id = 'bl-ref-' + createHash('sha256').update(`${normalize(name)}|${packKey(pack)}`).digest('hex').slice(0,20);
      add({ id, name, pack, brand:'', category:categoryFor(name,file), pricePaise,
        ...(mrpPaise ? {mrpPaise} : {}), imageUrl:row['tw-h-full src'],
        sourceUrl:`https://github.com/${repository}/blob/${sourceCommit}/${sourcePath}/${file}`,
        sourcePlatform:'Blinkit', sourceType:'licensed-reference', sourceCommit, sourceRecordIndex:index,
        referenceArea:'Reference dataset; delivery area unspecified', retrievedAt:'2026-12-24', sourceObservedAt:null,
      });
    }
  }
  report.total = catalog.length;
  for (const product of catalog) report.categories[product.category]=(report.categories[product.category]??0)+1;
  await writeFile(catalogFile,JSON.stringify(catalog,null,2)+'\n');
  await writeFile(resolve(root,'data/catalog-import-report.json'),JSON.stringify(report,null,2)+'\n');
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  importCatalog({ download:process.argv.includes('--download') })
    .then(report => console.log(JSON.stringify(report,null,2)))
    .catch(error => { console.error(error.message); process.exitCode=1; });
}
