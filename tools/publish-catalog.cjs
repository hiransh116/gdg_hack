// Publish a reviewed reference catalog with the Firebase CLI's existing login.
// Credentials remain in the CLI's private directory and are never copied here.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const { getGlobalDefaultAccount } = require('firebase-tools/lib/auth');
const { getCredentialPathAsync } = require('firebase-tools/lib/defaultCredentials');
const functionsRequire = require('node:module').createRequire(path.join(root, 'functions/package.json'));
const { initializeApp, applicationDefault } = functionsRequire('firebase-admin/app');
const { getFirestore } = functionsRequire('firebase-admin/firestore');

function approvedSource(product) {
  const source = new URL(product.sourceUrl);
  if (source.protocol !== 'https:') return false;
  if (source.hostname === 'blinkit.com') return true;
  return source.hostname === 'github.com' && product.sourceType === 'licensed-reference'
    && product.sourceCommit === '6712d1274f5f707305bd719828708d38d0656ba0'
    && /^\/vijaypatel7\/blinkit-clone\/blob\/6712d1274f5f707305bd719828708d38d0656ba0\/database\/mongodb\/seed\/data\/(masala|snacks)-products\.json$/.test(source.pathname);
}

async function main() {
  const projectId = process.argv[2];
  if (projectId !== 'cartsync-hacksync-7f26') throw new Error('Pass the approved CartSync project ID explicitly.');
  const products = JSON.parse(fs.readFileSync(path.join(root, 'data/catalog-reference.json'), 'utf8'));
  const ids = new Set();
  for (const p of products) {
    if (!/^bl-(?:\d+|ref-[a-f0-9]{20})$/.test(p.id) || ids.has(p.id) || !p.name || !p.pack || !p.category
      || !Number.isSafeInteger(p.pricePaise) || p.pricePaise <= 0
      || (p.mrpPaise != null && (!Number.isSafeInteger(p.mrpPaise) || p.mrpPaise < p.pricePaise))
      || new URL(p.imageUrl).protocol !== 'https:'
      || new URL(p.imageUrl).hostname !== 'cdn.grofers.com'
      || !approvedSource(p)
      || p.priceType !== 'reference' || p.merchantId !== 'demo-store') throw new Error(`Invalid record: ${p.id}`);
    ids.add(p.id);
  }
  if (!products.length || products.length > 5000) throw new Error('Review catalog size.');
  process.env.GOOGLE_APPLICATION_CREDENTIALS = await getCredentialPathAsync(getGlobalDefaultAccount());
  delete process.env.FIRESTORE_EMULATOR_HOST;
  initializeApp({ credential: applicationDefault(), projectId });
  const db = getFirestore();
  for (let offset = 0; offset < products.length; offset += 400) {
    const chunk = products.slice(offset, offset + 400);
    const existing = await db.getAll(...chunk.map(p => db.doc(`catalog/${p.id}`)));
    const batch = db.batch();
    for (const [index, product] of chunk.entries()) {
      const { id, ...data } = product;
      // A catalog refresh must not undo an administrator's sold-out flag.
      if (existing[index].exists) delete data.available;
      batch.set(db.doc(`catalog/${id}`), data, { merge: true });
    }
    await batch.commit();
  }
  for (let offset = 0; offset < products.length; offset += 400) {
    const chunk = products.slice(offset, offset + 400);
    const snapshots = await db.getAll(...chunk.map(p => db.doc(`catalog/${p.id}`)));
    if (snapshots.some((s,i) => ['imageUrl','pricePaise','name','pack','category','subcategory'].some(key => s.data()?.[key] !== chunk[i][key])
      || Object.entries(chunk[i].regionalStock ?? {}).some(([pin, observation]) =>
        ['status','observedAt','sourceUrl'].some(key => s.data()?.regionalStock?.[pin]?.[key] !== observation[key])))) throw new Error('Published data did not match.');
  }
  console.log(`Published and verified ${products.length} reference products in ${new Set(products.map(p => p.category)).size} categories.`);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
