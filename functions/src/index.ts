import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { CallableRequest, HttpsError, onCall } from 'firebase-functions/v2/https';

initializeApp();
const db = getFirestore();
const geminiApiKey = defineSecret('GEMINI_API_KEY');
const options = { region: 'asia-south1', maxInstances: 5 };
const geminiOptions = { region: 'asia-south1', maxInstances: 5, secrets: [geminiApiKey] };

function identity(request: CallableRequest): string {
  if (!request.auth || request.auth.token.email_verified !== true || request.auth.token.cartsyncTeam !== true) {
    throw new HttpsError('unauthenticated', 'Sign in with a verified Google account.');
  }
  return request.auth.uid;
}

function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) {
    throw new HttpsError('invalid-argument', 'Invalid document identifier.');
  }
  return value;
}

export const ensureProfile = onCall(options, async (request) => {
  const uid = identity(request);
  const profile = db.doc(`users/${uid}`);
  await db.runTransaction(async (tx) => {
    const existing = await tx.get(profile);
    if (!existing.exists) {
      tx.create(profile, {
        displayName: String(request.auth!.token.name ?? 'Member').slice(0, 100),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  });
  return { uid };
});

// Client supplies IDs and quantities. Price and availability always come from catalog.
export const changeCart = onCall(options, async (request) => {
  const uid = identity(request);
  const productId = identifier(request.data?.productId);
  const requestId = identifier(request.data?.requestId);
  const delta = request.data?.delta;
  if (delta !== 1 && delta !== -1) throw new HttpsError('invalid-argument', 'Invalid quantity change.');
  return db.runTransaction(async (tx) => {
    const cartRef = db.doc(`carts/${uid}`);
    const eventRef = db.doc(`users/${uid}/requests/${requestId}`);
    const [cart, product, event] = await Promise.all([
      tx.get(cartRef), tx.get(db.doc(`catalog/${productId}`)), tx.get(eventRef),
    ]);
    if (event.exists) return event.data();
    if (cart.data()?.activeGroupId) throw new HttpsError('failed-precondition', 'Leave your current pool before editing this cart.');
    if (!product.exists || product.data()?.available !== true) throw new HttpsError('not-found', 'Product is unavailable.');
    const items: Record<string, number> = { ...(cart.data()?.items ?? {}) };
    const next = (items[productId] ?? 0) + delta;
    if (next < 0 || next > 100) throw new HttpsError('invalid-argument', 'Quantity must be between 0 and 100.');
    if (next === 0) delete items[productId];
    else items[productId] = next;
    if (Object.keys(items).length > 50) throw new HttpsError('resource-exhausted', 'Cart can contain up to 50 products.');
    tx.set(cartRef, { uid, items, version: (cart.data()?.version ?? 0) + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.create(eventRef, { productId, delta, createdAt: FieldValue.serverTimestamp() });
    return { productId, quantity: next };
  });
});

export const joinPool = onCall(options, async (request) => {
  const uid = identity(request);
  const poolId = identifier(request.data?.poolId);
  return db.runTransaction(async (tx) => {
    const groupRef = db.doc(`groups/${poolId}`);
    const lobbyRef = db.doc(`lobby/${poolId}`);
    const cartRef = db.doc(`carts/${uid}`);
    if ((await tx.get(db.doc(`paymentPools/${poolId}`))).exists) throw new HttpsError('failed-precondition', 'Use the payment API for a paid pool.');
    const [group, cart] = await Promise.all([tx.get(groupRef), tx.get(cartRef)]);
    if (!group.exists) throw new HttpsError('not-found', 'Pool no longer exists.');
    const data = group.data()!;
    if (data.memberIds.includes(uid)) return { groupId: poolId };
    if (data.state !== 'OPEN' || data.expiresAt.toMillis() <= Date.now()) throw new HttpsError('failed-precondition', 'Pool is closed or expired.');
    if (data.memberIds.length >= data.capacity) throw new HttpsError('resource-exhausted', 'Pool is full.');
    if (!cart.exists || !Object.keys(cart.data()!.items ?? {}).length) throw new HttpsError('failed-precondition', 'Add products to your cart first.');
    if (cart.data()!.activeGroupId) throw new HttpsError('failed-precondition', 'Your cart already belongs to a pool.');
    const items = cart.data()!.items as Record<string, number>;
    const products = await Promise.all(Object.keys(items).map((id) => tx.get(db.doc(`catalog/${identifier(id)}`))));
    let subtotalPaise = 0;
    for (const product of products) {
      const value = product.data();
      if (!value || !value.available || value.merchantId !== data.merchantId || !Number.isSafeInteger(value.pricePaise) || value.pricePaise < 0) {
        throw new HttpsError('failed-precondition', 'A product is unavailable or belongs to another merchant.');
      }
      subtotalPaise += value.pricePaise * items[product.id];
    }
    tx.update(groupRef, {
      memberIds: [...data.memberIds, uid],
      [`memberCarts.${uid}`]: { items, subtotalPaise },
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.update(cartRef, { activeGroupId: poolId, updatedAt: FieldValue.serverTimestamp() });
    tx.update(lobbyRef, { members: data.memberIds.length + 1, subtotalPaise: (data.subtotalPaise ?? 0) + subtotalPaise, updatedAt: FieldValue.serverTimestamp() });
    tx.update(groupRef, { subtotalPaise: (data.subtotalPaise ?? 0) + subtotalPaise });
    return { groupId: poolId };
  });
});

export const leavePool = onCall(options, async (request) => {
  const uid = identity(request);
  const poolId = identifier(request.data?.poolId);
  return db.runTransaction(async (tx) => {
    const groupRef = db.doc(`groups/${poolId}`);
    if ((await tx.get(db.doc(`paymentPools/${poolId}`))).exists) throw new HttpsError('failed-precondition', 'Use the payment API for a paid pool.');
    const group = await tx.get(groupRef);
    if (!group.exists || !group.data()!.memberIds.includes(uid)) return { left: true };
    const data = group.data()!;
    if (data.state !== 'OPEN') throw new HttpsError('failed-precondition', 'This order has already been finalized.');
    if (data.hostId === uid && data.memberIds.length > 1) throw new HttpsError('failed-precondition', 'The host must stay until other members leave.');
    const subtotalPaise = data.subtotalPaise - data.memberCarts[uid].subtotalPaise;
    const memberIds = data.memberIds.filter((id: string) => id !== uid);
    const state = data.hostId === uid ? 'CANCELLED' : 'OPEN';
    tx.update(groupRef, { memberIds, subtotalPaise, state, [`memberCarts.${uid}`]: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
    tx.update(db.doc(`carts/${uid}`), { activeGroupId: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
    tx.update(db.doc(`lobby/${poolId}`), { members: memberIds.length, subtotalPaise, state, updatedAt: FieldValue.serverTimestamp() });
    return { left: true };
  });
});

export const updateOrderStatus = onCall(options, async (request) => {
  const uid = identity(request);
  const poolId = identifier(request.data?.poolId);
  const state = request.data?.state;
  const transitions: Record<string, string> = { OPEN: 'ORDERED', ORDERED: 'READY', READY: 'COMPLETED' };
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`groups/${poolId}`);
    if (state === 'ORDERED' && (await tx.get(db.doc(`paymentPools/${poolId}`))).exists) throw new HttpsError('failed-precondition', 'Independent payment approval is required.');
    const snapshot = await tx.get(ref);
    if (!snapshot.exists) throw new HttpsError('not-found', 'Order missing.');
    const group = snapshot.data()!;
    if (group.hostId !== uid) throw new HttpsError('permission-denied', 'Only the host can update this order.');
    if (group.state === state) return { state };
    if (transitions[group.state] !== state) throw new HttpsError('failed-precondition', 'Invalid order transition.');
    if (state === 'COMPLETED' && group.memberIds.some((id: string) => !group.collected?.[id])) throw new HttpsError('failed-precondition', 'Confirm all member pickups first.');
    tx.update(ref, { state, updatedAt: FieldValue.serverTimestamp() });
    tx.update(db.doc(`lobby/${poolId}`), { state, updatedAt: FieldValue.serverTimestamp() });
    if (state === 'COMPLETED') for (const memberId of group.memberIds) {
      tx.update(db.doc(`carts/${memberId}`), { activeGroupId: FieldValue.delete(), items: {}, updatedAt: FieldValue.serverTimestamp() });
    }
    return { state };
  });
});

export const confirmPickup = onCall(options, async (request) => {
  const uid = identity(request);
  const poolId = identifier(request.data?.poolId);
  const memberId = identifier(request.data?.memberId);
  await db.runTransaction(async (tx) => {
    const ref = db.doc(`groups/${poolId}`);
    const snapshot = await tx.get(ref);
    const group = snapshot.data();
    if (!group || group.hostId !== uid || !group.memberIds.includes(memberId)) throw new HttpsError('permission-denied', 'Host authorization required.');
    if (group.state !== 'READY') throw new HttpsError('failed-precondition', 'Order is not ready.');
    tx.update(ref, { [`collected.${memberId}`]: true, updatedAt: FieldValue.serverTimestamp() });
  });
  return { collected: true };
});

export const createPickupPoint = onCall(options, async (request) => {
  const uid = identity(request);
  const pickupPointId = identifier(request.data?.pickupPointId);
  const label = String(request.data?.label ?? '').trim().slice(0, 100);
  const lat = Number(request.data?.lat);
  const lng = Number(request.data?.lng);
  if (!label) throw new HttpsError('invalid-argument', 'Provide a pickup spot label.');
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new HttpsError('invalid-argument', 'Invalid coordinates.');
  }
  const ref = db.doc(`pickupPoints/${pickupPointId}`);
  const existing = await ref.get();
  const ownerTag = request.auth!.token.cartsyncPickupTag;
  if (typeof ownerTag !== 'string') throw new HttpsError('permission-denied', 'Refresh approved team access.');
  if (existing.exists && existing.data()?.ownerTag !== ownerTag) throw new HttpsError('permission-denied', 'Pickup point belongs to another member.');
  if (!existing.exists) {
    const batch = db.batch();
    batch.create(db.doc(`privatePickupPoints/${pickupPointId}`), {label,lat,lng,createdBy:uid,createdAt:FieldValue.serverTimestamp()});
    batch.create(ref,{label:'Shared pickup area',kind:'shared-area',areaLatE2:Math.round(lat*100),areaLngE2:Math.round(lng*100),active:true,ownerTag,createdAt:FieldValue.serverTimestamp()});
    await batch.commit();
  }
  return { pickupPointId };
});

export const createPool = onCall(options, async (request) => {
  const uid = identity(request);
  const pickupPointId = identifier(request.data?.pickupPointId);
  const poolId = identifier(request.data?.requestId);
  await db.runTransaction(async (tx) => {
    const groupRef = db.doc(`groups/${poolId}`);
    const [existing, point] = await Promise.all([tx.get(groupRef), tx.get(db.doc(`pickupPoints/${pickupPointId}`))]);
    if (existing.exists) {
      if (existing.data()!.hostId !== uid) throw new HttpsError('already-exists', 'Request ID already used.');
      return;
    }
    if (!point.exists || point.data()!.active !== true) throw new HttpsError('invalid-argument', 'Choose an approved pickup point.');
    if (point.data()!.kind === 'shared-area' && point.data()!.ownerTag !== request.auth!.token.cartsyncPickupTag) throw new HttpsError('permission-denied', 'Only the pickup creator can host here.');
    const expiresAt = Timestamp.fromMillis(Date.now() + 30 * 60_000);
    tx.create(groupRef, { hostId: uid, memberIds: [], memberCarts: {}, subtotalPaise: 0, merchantId: 'demo-store', pickupPointId, state: 'OPEN', capacity: 5, expiresAt, createdAt: FieldValue.serverTimestamp() });
    tx.create(db.doc(`lobby/${poolId}`), { place: point.data()!.label, pickupPointId, merchantId: 'demo-store', members: 0, goal: 5, state: 'OPEN', expiresAt, subtotalPaise: 0, createdAt: FieldValue.serverTimestamp() });
  });
  return { poolId };
});

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

async function callGeminiJson(parts: GeminiPart[], responseSchema: Record<string, unknown>): Promise<Record<string, unknown>> {
  const key = geminiApiKey.value();
  if (!key) throw new HttpsError('failed-precondition', 'GEMINI_API_KEY secret is not configured.');
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', responseSchema, temperature: 0.2 },
      }),
    },
  );
  if (!res.ok) {
    throw new HttpsError('unavailable', `Gemini request failed (HTTP ${res.status}).`);
  }
  const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const raw = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
  return JSON.parse(raw) as Record<string, unknown>;
}

export const suggestCart = onCall(geminiOptions, async (request) => {
  identity(request);
  const queryText = String(request.data?.query ?? '').trim().slice(0, 1000);
  const budgetPaise = Number(request.data?.budgetPaise ?? 0) || null;
  if (!queryText) throw new HttpsError('invalid-argument', 'Provide a shopping request.');

  const snap = await db.collection('catalog').where('available', '==', true).limit(200).get();
  const catalog = snap.docs.map((d) => ({
    id: d.id,
    name: String(d.data().name ?? ''),
    pack: String(d.data().pack ?? ''),
    category: String(d.data().category ?? ''),
    pricePaise: Number(d.data().pricePaise ?? 0),
  }));
  const catalogMap = new Map(catalog.map((c) => [c.id, c]));

  const parsed = await callGeminiJson(
    [
      {
        text: `You are CartSync's grounded shopping assistant. Map the user's request (English/Hindi/Hinglish) ONLY to exact item IDs from the catalog below. Never invent item IDs or prices.\nCatalog:\n${JSON.stringify(catalog.map((c) => ({ id: c.id, name: c.name, pack: c.pack, priceRs: c.pricePaise / 100 })))}\nUser request: ${queryText}${budgetPaise ? `\nBudget limit: ₹${budgetPaise / 100}` : ''}`,
      },
    ],
    {
      type: 'OBJECT',
      properties: {
        answer: { type: 'STRING' },
        lines: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: { itemId: { type: 'STRING' }, qty: { type: 'INTEGER' } },
            required: ['itemId', 'qty'],
          },
        },
        unmatched: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['answer', 'lines', 'unmatched'],
    },
  );

  const rawLines = Array.isArray(parsed.lines) ? (parsed.lines as { itemId?: string; qty?: number }[]) : [];
  const validLines = rawLines
    .filter((l) => typeof l.itemId === 'string' && catalogMap.has(l.itemId))
    .slice(0, 6)
    .map((l) => {
      const item = catalogMap.get(l.itemId!)!;
      return {
        itemId: item.id,
        name: item.name,
        pack: item.pack,
        pricePaise: item.pricePaise,
        qty: Math.min(20, Math.max(1, Math.round(Number(l.qty) || 1))),
      };
    });

  return {
    source: 'gemini',
    answer: String(parsed.answer ?? 'Here is your grounded cart proposal.'),
    lines: validLines,
    unmatched: Array.isArray(parsed.unmatched) ? parsed.unmatched.map(String).slice(0, 10) : [],
  };
});

export const readCartImage = onCall(geminiOptions, async (request) => {
  identity(request);
  const imageBase64 = String(request.data?.imageBase64 ?? '');
  const mimeType = String(request.data?.mimeType ?? '');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
    throw new HttpsError('invalid-argument', 'Upload a JPEG, PNG, or WebP image.');
  }
  if (!imageBase64 || imageBase64.length > 5_500_000) {
    throw new HttpsError('invalid-argument', 'Image is missing or exceeds size limit.');
  }

  const snap = await db.collection('catalog').where('available', '==', true).limit(200).get();
  const catalog = snap.docs.map((d) => ({
    id: d.id,
    name: String(d.data().name ?? ''),
    pack: String(d.data().pack ?? ''),
    pricePaise: Number(d.data().pricePaise ?? 0),
  }));
  const catalogMap = new Map(catalog.map((c) => [c.id, c]));

  const parsed = await callGeminiJson(
    [
      {
        text: `Extract grocery items and integer quantities from this shopping list or cart screenshot, and match each item ONLY to exact IDs from the catalog below. Put unreadable or missing items in unresolved.\nCatalog:\n${JSON.stringify(catalog.map((c) => ({ id: c.id, name: c.name, pack: c.pack })))}`,
      },
      { inlineData: { mimeType, data: imageBase64 } },
    ],
    {
      type: 'OBJECT',
      properties: {
        lines: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: { itemId: { type: 'STRING' }, qty: { type: 'INTEGER' } },
            required: ['itemId', 'qty'],
          },
        },
        unresolved: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['lines', 'unresolved'],
    },
  );

  const rawLines = Array.isArray(parsed.lines) ? (parsed.lines as { itemId?: string; qty?: number }[]) : [];
  const validLines = rawLines
    .filter((l) => typeof l.itemId === 'string' && catalogMap.has(l.itemId))
    .slice(0, 6)
    .map((l) => {
      const item = catalogMap.get(l.itemId!)!;
      return {
        itemId: item.id,
        name: item.name,
        pack: item.pack,
        pricePaise: item.pricePaise,
        qty: Math.min(20, Math.max(1, Math.round(Number(l.qty) || 1))),
      };
    });

  return {
    source: 'gemini',
    lines: validLines,
    unresolved: Array.isArray(parsed.unresolved) ? parsed.unresolved.map(String).slice(0, 15) : [],
  };
});

export const extractInvoice = onCall(geminiOptions, async (request) => {
  const uid = identity(request);
  const groupId = identifier(request.data?.groupId);
  const imageBase64 = String(request.data?.imageBase64 ?? '');
  const mimeType = String(request.data?.mimeType ?? '');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
    throw new HttpsError('invalid-argument', 'Upload a JPEG, PNG, or WebP receipt image.');
  }
  if (!imageBase64 || imageBase64.length > 5_500_000) {
    throw new HttpsError('invalid-argument', 'Receipt image is missing or exceeds size limit.');
  }
  const groupSnap = await db.doc(`groups/${groupId}`).get();
  const group = groupSnap.data();
  if (!groupSnap.exists || (!group?.memberIds?.includes(uid) && group?.hostId !== uid)) {
    throw new HttpsError('permission-denied', 'Only pool members can extract an invoice.');
  }

  const parsed = await callGeminiJson(
    [
      {
        text: 'Extract line items, quantities, item prices in paise (1 INR = 100 paise), delivery/handling fees in paise, discounts in paise, and final total in paise from this redacted receipt image. Never guess unreadable numbers; add a warning if unclear.',
      },
      { inlineData: { mimeType, data: imageBase64 } },
    ],
    {
      type: 'OBJECT',
      properties: {
        lineDrafts: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              name: { type: 'STRING' },
              qty: { type: 'INTEGER' },
              lineTotalPaise: { type: 'INTEGER' },
            },
            required: ['name', 'qty', 'lineTotalPaise'],
          },
        },
        subtotalPaise: { type: 'INTEGER' },
        feePaise: { type: 'INTEGER' },
        discountPaise: { type: 'INTEGER' },
        totalPaise: { type: 'INTEGER' },
        warnings: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['lineDrafts', 'subtotalPaise', 'feePaise', 'discountPaise', 'totalPaise', 'warnings'],
    },
  );

  return { source: 'gemini', ...parsed };
});
