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

async function main() {
  const projectId = process.argv[2];
  if (projectId !== 'cartsync-hacksync-7f26') throw new Error('Pass the approved CartSync project ID explicitly.');
  const products = JSON.parse(fs.readFileSync(path.join(root, 'data/catalog-reference.json'), 'utf8'));
  const ids = new Set();
  for (const p of products) {
    if (!/^bl-\d+$/.test(p.id) || ids.has(p.id) || !p.name || !p.pack || !p.category
      || !Number.isSafeInteger(p.pricePaise) || p.pricePaise <= 0
      || new URL(p.imageUrl).hostname !== 'cdn.grofers.com'
      || new URL(p.sourceUrl).hostname !== 'blinkit.com'
      || p.priceType !== 'reference' || p.merchantId !== 'demo-store') throw new Error(`Invalid record: ${p.id}`);
    ids.add(p.id);
  }
  if (!products.length || products.length > 5000) throw new Error('Review catalog size.');
  process.env.GOOGLE_APPLICATION_CREDENTIALS = await getCredentialPathAsync(getGlobalDefaultAccount());
  delete process.env.FIRESTORE_EMULATOR_HOST;
  initializeApp({ credential: applicationDefault(), projectId });
  const db = getFirestore();
  for (let offset = 0; offset < products.length; offset += 400) {
    const batch = db.batch();
    for (const { id, ...data } of products.slice(offset, offset + 400)) batch.set(db.doc(`catalog/${id}`), data, { merge: true });
    await batch.commit();
  }
  const snapshots = await db.getAll(...products.map(p => db.doc(`catalog/${p.id}`)));
  if (snapshots.some((s,i) => s.data()?.imageUrl !== products[i].imageUrl || s.data()?.pricePaise !== products[i].pricePaise)) throw new Error('Published data did not match.');
  console.log(`Published and verified ${products.length} reference products in ${new Set(products.map(p => p.category)).size} categories.`);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
