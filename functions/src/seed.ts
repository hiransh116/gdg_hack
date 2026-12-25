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

const panIndiaPickupPoints = [
  { id: 'library', label: 'Central Library Gate (Indore)', city: 'Indore', lat: 22.5204, lng: 75.9207 },
  { id: 'main-gate', label: 'Main Gate Pickup Point (Indore)', city: 'Indore', lat: 22.5179, lng: 75.9182 },
  { id: 'indiranagar-metro', label: 'Indiranagar Metro Gate (Bengaluru)', city: 'Bengaluru', lat: 12.9784, lng: 77.6408 },
  { id: 'koramangala-bdao', label: 'Koramangala BDA Complex (Bengaluru)', city: 'Bengaluru', lat: 12.9352, lng: 77.6245 },
  { id: 'powai-hiranandani', label: 'Hiranandani Galleria Plaza (Mumbai)', city: 'Mumbai', lat: 19.1197, lng: 72.9051 },
  { id: 'hauz-khas-metro', label: 'Hauz Khas Metro Exit 1 (Delhi NCR)', city: 'Delhi NCR', lat: 28.5433, lng: 77.2066 },
  { id: 'cyber-hub-dlf', label: 'DLF CyberHub Atrium (Gurugram)', city: 'Delhi NCR', lat: 28.4950, lng: 77.0895 },
  { id: 'banjara-gvk', label: 'Banjara Hills Rd 1 Junction (Hyderabad)', city: 'Hyderabad', lat: 17.4156, lng: 78.4488 },
  { id: 'kothrud-metro', label: 'Vanaz / Kothrud Metro Gate (Pune)', city: 'Pune', lat: 18.5089, lng: 73.8075 },
  { id: 'adyar-signal', label: 'Adyar Depot Public Point (Chennai)', city: 'Chennai', lat: 13.0012, lng: 80.2565 },
];

async function seed(): Promise<void> {
  const batch = db.batch();
  const referenceProducts = JSON.parse(readFileSync(resolve(__dirname, '../../data/catalog-reference.json'), 'utf8')) as { id: string; [key: string]: unknown }[];
  const indiaDemoProducts = JSON.parse(readFileSync(resolve(__dirname, '../../data/catalog-demo-india.json'), 'utf8')) as { id: string; [key: string]: unknown }[];
  // Keep the expanded catalog within Firestore's per-batch write limit.
  const catalogProducts = [...referenceProducts, ...indiaDemoProducts];
  for (let offset = 0; offset < catalogProducts.length; offset += 400) {
    const catalogBatch = db.batch();
    for (const { id, ...product } of catalogProducts.slice(offset, offset + 400)) {
      catalogBatch.set(db.doc(`catalog/${id}`), product, { merge: true });
    }
    await catalogBatch.commit();
  }
  for (const { id, ...product } of products) batch.set(db.doc(`catalog/${id}`), { ...product, merchantId: 'demo-store', available: true });
  for (const point of panIndiaPickupPoints) {
    batch.set(db.doc(`pickupPoints/${point.id}`), { label: point.label, city: point.city, lat: point.lat, lng: point.lng, active: true }, { merge: true });
    if (hosted) continue;
    const existing = await db.doc(`groups/${point.id}`).get();
    if (existing.exists) continue;
    const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60_000);
    batch.set(db.doc(`groups/${point.id}`), { hostId: 'demo-host', memberIds: [], memberCarts: {}, merchantId: 'demo-store', pickupPointId: point.id, capacity: 5, state: 'OPEN', subtotalPaise: 0, expiresAt });
    batch.set(db.doc(`lobby/${point.id}`), { place: point.label, members: 0, goal: 5, state: 'OPEN', merchantId: 'demo-store', pickupPointId: point.id, subtotalPaise: 0, expiresAt });
  }
  await batch.commit();
  console.log(hosted ? 'Pan-India sample catalog and approved pickup points saved to CartSync.' : 'Local pan-India catalog and pickup pools seeded.');
}
seed().catch((error) => { console.error(error); process.exitCode = 1; });
