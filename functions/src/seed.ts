import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const hosted = process.argv.includes('--hosted');
if (hosted && process.env.GCLOUD_PROJECT !== 'cartsync-hacksync-7f26') throw new Error('Hosted seed requires the CartSync project.');
if (!hosted && !process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Local seed requires the Firestore emulator.');
initializeApp({ projectId: hosted ? 'cartsync-hacksync-7f26' : 'demo-cartsync' });
const db = getFirestore();
const products = [
  { id: 'milk', name: 'Taaza toned milk', brand: 'Amul', pack: '500 ml', pricePaise: 2800, category: 'Groceries', emoji: '🥛', color: 'sky', note: 'Everyday essential' },
  { id: 'bread', name: 'Whole wheat bread', brand: 'English Oven', pack: '400 g', pricePaise: 4500, category: 'Groceries', emoji: '🍞', color: 'sand', note: 'Freshly baked' },
  { id: 'bananas', name: 'Fresh bananas', brand: 'Local produce', pack: '6 pieces', pricePaise: 3800, category: 'Groceries', emoji: '🍌', color: 'lemon', note: 'Good for sharing' },
  { id: 'chips', name: 'Classic salted chips', brand: "Lay’s", pack: '52 g', pricePaise: 2000, category: 'Snacks', emoji: '🥔', color: 'peach', note: 'Study break pick' },
  { id: 'coffee', name: 'Classic instant coffee', brand: 'Nescafé', pack: '50 g', pricePaise: 16500, category: 'Drinks', emoji: '☕', color: 'rose', note: 'Late night fuel' },
  { id: 'soap', name: 'Neem face wash', brand: 'Himalaya', pack: '100 ml', pricePaise: 11500, category: 'Home', emoji: '🧴', color: 'mint', note: 'Personal care' },
];

async function seed(): Promise<void> {
  const batch = db.batch();
  const referenceProducts = JSON.parse(readFileSync(resolve(__dirname, '../../data/catalog-reference.json'), 'utf8')) as { id: string; [key: string]: unknown }[];
  for (let offset = 0; offset < referenceProducts.length; offset += 400) {
    const catalogBatch = db.batch();
    for (const { id, ...product } of referenceProducts.slice(offset,offset+400)) catalogBatch.set(db.doc(`catalog/${id}`), product, { merge: true });
    await catalogBatch.commit();
  }
  for (const { id, ...product } of products) batch.set(db.doc(`catalog/${id}`), { ...product, merchantId: 'demo-store', available: true });
  for (const [id, label] of [['library', 'Central Library Gate'], ['main-gate', 'Main Gate pickup point']]) {
    batch.set(db.doc(`pickupPoints/${id}`), { label, active: true });
    if (hosted) continue;
    const existing = await db.doc(`groups/${id}`).get();
    if (existing.exists) continue;
    const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60_000);
    batch.set(db.doc(`groups/${id}`), { hostId: 'demo-host', memberIds: [], memberCarts: {}, merchantId: 'demo-store', pickupPointId: id, capacity: 5, state: 'OPEN', subtotalPaise: 0, expiresAt });
    batch.set(db.doc(`lobby/${id}`), { place: label, members: 0, goal: 5, state: 'OPEN', merchantId: 'demo-store', pickupPointId: id, subtotalPaise: 0, expiresAt });
  }
  await batch.commit();
  console.log(hosted ? 'Sample catalog and approved pickup points saved to CartSync.' : 'Local sample catalog and pickup pools seeded. Existing groups preserved.');
}
seed().catch((error) => { console.error(error); process.exitCode = 1; });
