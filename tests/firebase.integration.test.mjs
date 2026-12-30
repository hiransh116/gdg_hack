import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { createRequire } from 'node:module';

test('Callable functions persist carts, deduplicate retries, enforce capacity and validate host actions', async () => {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
  process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
  const require = createRequire(new URL('../functions/package.json', import.meta.url));
  const { initializeApp, deleteApp } = require('firebase-admin/app');
  const { getAuth } = require('firebase-admin/auth');
  const { getFirestore } = require('firebase-admin/firestore');
  const admin = initializeApp({ projectId: 'demo-cartsync' }, `integration-${Date.now()}`);
  const db = getFirestore(admin);
  const identities = [];
  async function createIdentity() {
    const email = `test-${crypto.randomUUID()}@example.com`;
    const record = await getAuth(admin).createUser({ email, password: 'Integration-Only-1234', emailVerified: true });
    await getAuth(admin).setCustomUserClaims(record.uid,{cartsyncTeam:true,cartsyncPickupTag:`owner-${record.uid}`});
    identities.push(record.uid);
    const response = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Integration-Only-1234', returnSecureToken: true }),
    });
    const session = await response.json();
    assert.ok(session.idToken, JSON.stringify(session));
    return { uid: record.uid, token: session.idToken };
  }
  async function call(user, name, data) {
    const response = await fetch(`http://127.0.0.1:5001/demo-cartsync/asia-south1/${name}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` }, body: JSON.stringify({ data }),
    });
    return response.json();
  }
  const poolId = `test-${crypto.randomUUID()}`;
  try {
    const [host, first, second] = await Promise.all([createIdentity(), createIdentity(), createIdentity()]);
    await db.doc('catalog/test-product').set({ available: true, merchantId: 'demo-store', pricePaise: 2800 });
    await db.doc('pickupPoints/test-point').set({ active: true, label: 'Test pickup' });
    for (const user of [host, first, second]) {
      assert.ok((await call(user, 'ensureProfile', {})).result);
      const data = { productId: 'test-product', delta: 1, requestId: crypto.randomUUID() };
      await call(user, 'changeCart', data);
      await call(user, 'changeCart', data);
      assert.equal((await db.doc(`carts/${user.uid}`).get()).data().items['test-product'], 1);
    }
    assert.ok((await call(host, 'createPool', { pickupPointId: 'test-point', requestId: poolId })).result);
    await db.doc(`groups/${poolId}`).update({ capacity: 2 });
    await call(host, 'joinPool', { poolId });
    const joins = await Promise.all([call(first, 'joinPool', { poolId }), call(second, 'joinPool', { poolId })]);
    assert.equal(joins.filter((result) => result.result).length, 1);
    const group = (await db.doc(`groups/${poolId}`).get()).data();
    assert.equal(group.memberIds.length, 2);
    assert.equal(group.subtotalPaise, 5600);
    await call(host, 'joinPool', { poolId });
    assert.equal((await db.doc(`groups/${poolId}`).get()).data().memberIds.length, 2);
    const guest = group.memberIds.includes(first.uid) ? first : second;
    assert.equal((await call(guest, 'updateOrderStatus', { poolId, state: 'ORDERED' })).error.status, 'PERMISSION_DENIED');
    assert.ok((await call(host, 'updateOrderStatus', { poolId, state: 'ORDERED' })).result);
    assert.ok((await call(host, 'updateOrderStatus', { poolId, state: 'READY' })).result);
    assert.equal((await call(host, 'updateOrderStatus', { poolId, state: 'COMPLETED' })).error.status, 'FAILED_PRECONDITION');
    for (const memberId of group.memberIds) assert.ok((await call(host, 'confirmPickup', { poolId, memberId })).result);
    assert.ok((await call(host, 'updateOrderStatus', { poolId, state: 'COMPLETED' })).result);
    assert.deepEqual((await db.doc(`carts/${host.uid}`).get()).data().items, {});
  } finally {
    for (const uid of identities) {
      await getAuth(admin).deleteUser(uid);
      await db.recursiveDelete(db.doc(`users/${uid}`));
      await db.doc(`carts/${uid}`).delete();
    }
    await Promise.all([db.doc(`groups/${poolId}`).delete(), db.doc(`lobby/${poolId}`).delete(), db.doc('catalog/test-product').delete(), db.doc('pickupPoints/test-point').delete()]);
    await deleteApp(admin);
  }
});

test('Firestore protects carts, profiles, private locations and group membership', async () => {
  const environment = await initializeTestEnvironment({
    projectId: 'demo-cartsync',
    firestore: { host: '127.0.0.1', port: 8080, rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
  try {
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'carts/test-alice'), { uid: 'test-alice', items: { milk: 1 } });
      await setDoc(doc(db, 'users/test-alice'), { displayName: 'Alice' });
      await setDoc(doc(db, 'groups/test-private'), { memberIds: ['test-alice'] });
      await setDoc(doc(db, 'privateOrigins/test-alice'), { lat: 22, lng: 75 });
    });
    const alice = environment.authenticatedContext('test-alice', { email_verified: true, cartsyncTeam:true }).firestore();
    const bob = environment.authenticatedContext('test-bob', { email_verified: true, cartsyncTeam:true }).firestore();
    const guest = environment.unauthenticatedContext().firestore();
    const unverified = environment.authenticatedContext('test-alice', { email_verified: false }).firestore();
    await assertSucceeds(getDoc(doc(alice, 'carts/test-alice')));
    await assertSucceeds(getDoc(doc(alice, 'groups/test-private')));
    await assertFails(getDoc(doc(bob, 'carts/test-alice')));
    await assertFails(getDoc(doc(bob, 'groups/test-private')));
    await assertFails(getDoc(doc(guest, 'users/test-alice')));
    await assertFails(getDoc(doc(unverified, 'carts/test-alice')));
    await assertFails(setDoc(doc(alice, 'carts/test-alice'), { items: { milk: 999 } }));
    await assertFails(setDoc(doc(alice, 'catalog/fake'), { pricePaise: 0 }));
    await assertFails(getDoc(doc(bob, 'privateOrigins/test-alice')));
  } finally { await environment.cleanup(); }
});
