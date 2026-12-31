// Catalog-only preview refresh. Hardcoded emulator destination prevents live writes.
const { createRequire } = require('node:module');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const functionsRequire = createRequire(path.join(root, 'functions/package.json'));
const { initializeApp } = functionsRequire('firebase-admin/app');
const { getFirestore } = functionsRequire('firebase-admin/firestore');
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
initializeApp({ projectId: 'demo-cartsync' });
const db = getFirestore();
const products = require('../data/catalog-reference.json');
(async () => {
  for (let i = 0; i < products.length; i += 400) {
    const batch = db.batch();
    for (const { id, ...product } of products.slice(i, i + 400)) batch.set(db.doc(`catalog/${id}`), product, { merge: true });
    await batch.commit();
  }
  console.log(`Refreshed ${products.length} products in the local emulator only.`);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
