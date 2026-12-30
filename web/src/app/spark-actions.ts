import type { User } from 'firebase/auth';
import {
  arrayRemove, arrayUnion, deleteField, doc, getDoc, increment, runTransaction,
  serverTimestamp, setDoc, Timestamp, writeBatch,
} from 'firebase/firestore';
import type { Firestore, Transaction } from 'firebase/firestore';

type Items = Record<string, number>;
// Six distinct lines keep server-side catalog lookups within Firestore's rules budget.
const maxCartLines = 6;

function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) throw new Error('Invalid identifier.');
  return value;
}

async function quote(tx: Transaction, db: Firestore, items: Items): Promise<number> {
  const entries = Object.entries(items);
  if (!entries.length) throw new Error('Add products to your cart first.');
  if (entries.length > maxCartLines) throw new Error('A shared demo cart supports up to 6 different products. Remove one before adding another.');
  const products = await Promise.all(entries.map(([productId]) => tx.get(doc(db, 'catalog', id(productId)))));
  return products.reduce((total, product, index) => {
    const quantity = entries[index][1];
    const value = product.data();
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100 || !value?.['available'] || value['merchantId'] !== 'demo-store' || !Number.isSafeInteger(value['pricePaise']) || value['pricePaise'] <= 0) {
      throw new Error('A product or quantity is unavailable. Review your cart.');
    }
    return total + quantity * value['pricePaise'];
  }, 0);
}

// Every write is independently checked by firestore.rules on Firebase's servers.
export async function executeSparkAction(db: Firestore, user: User, name: string, input: unknown): Promise<unknown> {
  const data = input as Record<string, unknown>;
  const uid = user.uid;
  const cartRef = doc(db, 'carts', uid);
  if (name === 'ensureProfile') {
    return runTransaction(db, async (tx) => {
      const ref = doc(db, 'users', uid);
      if (!(await tx.get(ref)).exists()) tx.set(ref, {
        displayName: (user.displayName || 'Member').slice(0, 100),
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
      return { uid };
    });
  }
  if (name === 'changeCart') {
    const productId = id(data['productId']);
    const requestId = id(data['requestId']);
    const delta = data['delta'];
    if (delta !== 1 && delta !== -1) throw new Error('Invalid quantity change.');
    return runTransaction(db, async (tx) => {
      const receiptRef = doc(db, 'users', uid, 'requests', requestId);
      const [snapshot, receipt] = await Promise.all([tx.get(cartRef), tx.get(receiptRef)]);
      if (receipt.exists()) return receipt.data();
      const cart = snapshot.data();
      if (cart?.['activeGroupId']) throw new Error('Leave or complete your pool before changing this cart.');
      const items: Items = { ...(cart?.['items'] ?? {}) };
      const quantity = (items[productId] ?? 0) + delta;
      if (quantity < 0 || quantity > 100) throw new Error('Quantity must be between 0 and 100.');
      if (quantity === 0) delete items[productId];
      else items[productId] = quantity;
      // Reducing an existing line must remain possible after a product sells out.
      if (delta === 1 && Object.keys(items).length) await quote(tx, db, items);
      const version = (cart?.['version'] ?? 0) + 1;
      tx.set(cartRef, { uid, items, version, lastRequestId: requestId, updatedAt: serverTimestamp() });
      tx.set(receiptRef, { productId, delta, version, createdAt: serverTimestamp() });
      return { quantity };
    });
  }
  if (name === 'createPickupPoint') {
    const pickupPointId = id(data['pickupPointId']);
    const label = typeof data['label'] === 'string' ? data['label'].trim().slice(0, 100) : '';
    const lat = Number(data['lat']);
    const lng = Number(data['lng']);
    if (!label) throw new Error('Enter a pickup spot name.');
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      throw new Error('Invalid pickup coordinates.');
    }
    const pointRef = doc(db, 'pickupPoints', pickupPointId);
    const existing = await getDoc(pointRef);
    if (!existing.exists()) {
      const claims = (await user.getIdTokenResult()).claims;
      if (typeof claims['cartsyncPickupTag'] !== 'string') throw new Error('Refresh your approved team session.');
      const batch = writeBatch(db);
      batch.set(doc(db,'privatePickupPoints',pickupPointId),{label,lat,lng,createdBy:uid,createdAt:serverTimestamp()});
      batch.set(pointRef,{label:'Shared pickup area',kind:'shared-area',areaLatE2:Math.round(lat*100),areaLngE2:Math.round(lng*100),ownerTag:claims['cartsyncPickupTag'],active:true,createdAt:serverTimestamp()});
      await batch.commit();
    }
    return { pickupPointId };
  }
  if (name === 'createPool') {
    const poolId = id(data['requestId']);
    const pickupPointId = id(data['pickupPointId']);
    return runTransaction(db, async (tx) => {
      const [cart, point] = await Promise.all([tx.get(cartRef), tx.get(doc(db, 'pickupPoints', pickupPointId))]);
      if (cart.data()?.['activeGroupId'] === poolId) return { poolId };
      if (cart.data()?.['activeGroupId']) throw new Error('Your cart already belongs to a pool.');
      if (!point.data()?.['active']) throw new Error('Choose an approved pickup point.');
      const items = cart.data()?.['items'] ?? {};
      const subtotalPaise = await quote(tx, db, items);
      const expiresAt = Timestamp.fromMillis(Date.now() + 30 * 60_000);
      tx.set(doc(db, 'groups', poolId), {
        hostId: uid, memberIds: [uid], memberCarts: { [uid]: { items, subtotalPaise } },
        merchantId: 'demo-store', pickupPointId, capacity: 5, state: 'OPEN', subtotalPaise,
        collected: {}, expiresAt, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'lobby', poolId), {
        place: point.data()!['label'], pickupPointId, merchantId: 'demo-store', members: 1,
        goal: 5, state: 'OPEN', subtotalPaise, expiresAt,
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
      tx.update(cartRef, { activeGroupId: poolId, updatedAt: serverTimestamp() });
      return { poolId };
    });
  }
  const poolId = id(data['poolId']);
  const groupRef = doc(db, 'groups', poolId);
  const lobbyRef = doc(db, 'lobby', poolId);
  if (name === 'joinPool') {
    return runTransaction(db, async (tx) => {
      // Public aggregate data can be read before joining. Private group carts stay protected.
      const [cart, lobby] = await Promise.all([tx.get(cartRef), tx.get(lobbyRef)]);
      if (cart.data()?.['activeGroupId'] === poolId) return { groupId: poolId };
      if (cart.data()?.['activeGroupId']) throw new Error('Your cart already belongs to a pool.');
      const pool = lobby.data();
      if (!pool || pool['state'] !== 'OPEN' || pool['expiresAt'].toMillis() <= Date.now()) throw new Error('Pool is closed or expired.');
      if (pool['members'] >= pool['goal']) throw new Error('Pool is full.');
      const items = cart.data()?.['items'] ?? {};
      const subtotalPaise = await quote(tx, db, items);
      tx.update(groupRef, {
        memberIds: arrayUnion(uid), [`memberCarts.${uid}`]: { items, subtotalPaise },
        subtotalPaise: increment(subtotalPaise), updatedAt: serverTimestamp(),
      });
      tx.update(lobbyRef, { members: increment(1), subtotalPaise: increment(subtotalPaise), updatedAt: serverTimestamp() });
      tx.update(cartRef, { activeGroupId: poolId, updatedAt: serverTimestamp() });
      return { groupId: poolId };
    });
  }
  return runTransaction(db, async (tx) => {
    const snapshot = await tx.get(groupRef);
    if (!snapshot.exists()) throw new Error('Order missing.');
    const group = snapshot.data();
    if (name === 'leavePool') {
      if (!group['memberIds'].includes(uid)) return { left: true };
      if (group['state'] !== 'OPEN') throw new Error('This order has already been finalized.');
      if (group['hostId'] === uid && group['memberIds'].length > 1) throw new Error('The host must stay until other members leave.');
      const share = group['memberCarts'][uid].subtotalPaise;
      const state = group['hostId'] === uid ? 'CANCELLED' : 'OPEN';
      tx.update(groupRef, { memberIds: arrayRemove(uid), [`memberCarts.${uid}`]: deleteField(), subtotalPaise: increment(-share), state, updatedAt: serverTimestamp() });
      tx.update(lobbyRef, { members: increment(-1), subtotalPaise: increment(-share), state, updatedAt: serverTimestamp() });
      tx.update(cartRef, { activeGroupId: deleteField(), updatedAt: serverTimestamp() });
      return { left: true };
    }
    if (group['hostId'] !== uid) throw new Error('Only the host can update this order.');
    if (name === 'confirmPickup') {
      const memberId = id(data['memberId']);
      if (group['state'] !== 'READY' || !group['memberIds'].includes(memberId)) throw new Error('Pickup is unavailable.');
      tx.update(groupRef, { [`collected.${memberId}`]: true, updatedAt: serverTimestamp() });
      return { collected: true };
    }
    if (name !== 'updateOrderStatus') throw new Error('Unsupported action.');
    const state = data['state'];
    const transitions: Record<string, string> = { OPEN: 'ORDERED', ORDERED: 'READY', READY: 'COMPLETED' };
    if (group['state'] === state) return { state };
    if (transitions[group['state']] !== state) throw new Error('Invalid order transition.');
    if (state === 'COMPLETED' && group['memberIds'].some((memberId: string) => !group['collected']?.[memberId])) throw new Error('Confirm all pickups first.');
    tx.update(groupRef, { state, updatedAt: serverTimestamp() });
    tx.update(lobbyRef, { state, updatedAt: serverTimestamp() });
    if (state === 'COMPLETED') for (const memberId of group['memberIds']) {
      tx.update(doc(db, 'carts', memberId), { activeGroupId: deleteField(), items: {}, updatedAt: serverTimestamp() });
    }
    return { state };
  });
}
