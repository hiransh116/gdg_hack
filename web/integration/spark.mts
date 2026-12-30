import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { executeSparkAction } from '../src/app/spark-actions.ts';

test('Spark actions enforce ownership, price integrity, concurrent capacity and pickup lifecycle', async () => {
  const projectId = 'demo-cartsync';
  const environment = await initializeTestEnvironment({ projectId, firestore: {
    host: '127.0.0.1', port: 8080,
    rules: await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8'),
  } });
  const users = Array.from({ length: 7 }, (_, index) => {
    const uid = `spark-${crypto.randomUUID()}`;
    const app = initializeApp({ projectId }, uid);
    const db = getFirestore(app);
    connectFirestoreEmulator(db, '127.0.0.1', 8080, { mockUserToken: { sub: uid, email_verified: true, cartsyncTeam:true, cartsyncPickupTag:`owner-${uid}` } });
    const user = { uid, displayName: `Test member ${index}` } as User;
    return { uid, app, db, user, call: (name: string, data: unknown) => executeSparkAction(db, user, name, data) };
  });
  const [host, ...others] = users;
  const poolId = `spark-${crypto.randomUUID()}`;
  const products = ['milk','bread','bl-530158','bl-333324','bl-509','bl-ref-0123456789abcdefabcd'];
  await environment.withSecurityRulesDisabled(async (context) => {
    const { doc, setDoc } = await import('../../node_modules/firebase/firestore/dist/index.mjs');
    const db = context.firestore();
    for (const productId of products) await setDoc(doc(db, 'catalog', productId), { available: true, merchantId: 'demo-store', pricePaise: 2800 });
    await setDoc(doc(db, 'catalog', 'extra-line'), { available: true, merchantId: 'demo-store', pricePaise: 100 });
    await setDoc(doc(db, 'catalog', 'unavailable'), { available: false, merchantId: 'demo-store', pricePaise: 100 });
    await setDoc(doc(db, 'pickupPoints', 'spark-point'), { label: 'Test pickup', active: true });
  });
  try {
    for (const member of users) {
      await member.call('ensureProfile', {});
      const data = { productId: 'milk', delta: 1, requestId: crypto.randomUUID() };
      await member.call('changeCart', data);
      await member.call('changeCart', data);
      assert.equal((await getDoc(doc(member.db, 'carts', member.uid))).data()!['items'].milk, 1);
    }
    // Stock can change after saving a cart: users must still be able to remove it.
    const soldOutOwner=others.at(-1)!;
    await soldOutOwner.call('changeCart',{productId:'milk',delta:1,requestId:crypto.randomUUID()});
    await environment.withSecurityRulesDisabled(async context=>{
      const {doc,updateDoc}=await import('../../node_modules/firebase/firestore/dist/index.mjs');
      await updateDoc(doc(context.firestore(),'catalog','milk'),{available:false});
    });
    await assert.rejects(soldOutOwner.call('changeCart',{productId:'milk',delta:1,requestId:crypto.randomUUID()}));
    await soldOutOwner.call('changeCart',{productId:'milk',delta:-1,requestId:crypto.randomUUID()});
    await soldOutOwner.call('changeCart',{productId:'milk',delta:-1,requestId:crypto.randomUUID()});
    const empty=(await getDoc(doc(soldOutOwner.db,'carts',soldOutOwner.uid))).data()!;
    assert.deepEqual(empty['items'],{});
    const negativeId=crypto.randomUUID();const negative=writeBatch(soldOutOwner.db);
    negative.set(doc(soldOutOwner.db,'carts',soldOutOwner.uid),{...empty,items:{milk:-1},version:empty['version']+1,lastRequestId:negativeId,updatedAt:serverTimestamp()});
    negative.set(doc(soldOutOwner.db,'users',soldOutOwner.uid,'requests',negativeId),{productId:'milk',delta:-1,version:empty['version']+1,createdAt:serverTimestamp()});
    await assertFails(negative.commit());
    await environment.withSecurityRulesDisabled(async context=>{
      const {doc,updateDoc}=await import('../../node_modules/firebase/firestore/dist/index.mjs');
      await updateDoc(doc(context.firestore(),'catalog','milk'),{available:true});
    });
    await soldOutOwner.call('changeCart',{productId:'milk',delta:1,requestId:crypto.randomUUID()});
    for (const productId of products.slice(1)) await host.call('changeCart', { productId, delta: 1, requestId: crypto.randomUUID() });
    await assert.rejects(host.call('changeCart', { productId: 'extra-line', delta: 1, requestId: crypto.randomUUID() }), /6 different/);
    await assert.rejects(others[0].call('changeCart', { productId: 'unavailable', delta: 1, requestId: crypto.randomUUID() }));
    await assertFails(getDoc(doc(others[0].db, 'carts', host.uid)));

    // Submit a forged quantity with a correctly shaped receipt, bypassing application checks.
    const cart = (await getDoc(doc(host.db, 'carts', host.uid))).data()!;
    async function forgedLine(productId: string) {
      const id = crypto.randomUUID();
      const write = writeBatch(host.db);
      write.set(doc(host.db, 'carts', host.uid), { ...cart, items: { ...cart['items'], [productId]: 1 }, version: cart['version'] + 1, lastRequestId: id, updatedAt: serverTimestamp() });
      write.set(doc(host.db, 'users', host.uid, 'requests', id), { productId, delta: 1, version: cart['version'] + 1, createdAt: serverTimestamp() });
      await assertFails(write.commit());
    }
    await forgedLine('extra-line');
    await forgedLine('unknown-product');
    const requestId = crypto.randomUUID();
    const batch = writeBatch(host.db);
    batch.set(doc(host.db, 'carts', host.uid), { ...cart, items: { milk: 999 }, version: cart['version'] + 1, lastRequestId: requestId, updatedAt: serverTimestamp() });
    batch.set(doc(host.db, 'users', host.uid, 'requests', requestId), { productId: 'milk', delta: 1, version: cart['version'] + 1, createdAt: serverTimestamp() });
    await assertFails(batch.commit());

    // Existing carts from the earlier Functions backend have no request marker.
    await environment.withSecurityRulesDisabled(async (context) => {
      const { doc, updateDoc, deleteField } = await import('../../node_modules/firebase/firestore/dist/index.mjs');
      for (const member of users) await updateDoc(doc(context.firestore(), 'carts', member.uid), { lastRequestId: deleteField() });
    });

    await host.call('createPool', { pickupPointId: 'spark-point', requestId: poolId });
    await host.call('createPool', { pickupPointId: 'spark-point', requestId: poolId });
    const joins = await Promise.allSettled(others.map((member) => member.call('joinPool', { poolId })));
    assert.equal(joins.filter((result) => result.status === 'fulfilled').length, 4);
    const group = (await getDoc(doc(host.db, 'groups', poolId))).data()!;
    assert.equal(group['memberIds'].length, 5);
    assert.equal(group['subtotalPaise'], 28000);
    const member = others.find((candidate) => group['memberIds'].includes(candidate.uid))!;
    const outsider = others.find((candidate) => !group['memberIds'].includes(candidate.uid))!;
    await assertFails(getDoc(doc(outsider.db, 'groups', poolId)));
    await member.call('joinPool', { poolId });
    await assertFails(updateDoc(doc(member.db, 'groups', poolId), { state: 'ORDERED', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(host.db, 'groups', poolId), { subtotalPaise: 1, updatedAt: serverTimestamp() }));
    await assert.rejects(member.call('changeCart', { productId: 'milk', delta: 1, requestId: crypto.randomUUID() }));

    await member.call('leavePool', { poolId });
    await member.call('joinPool', { poolId });
    await host.call('updateOrderStatus', { poolId, state: 'ORDERED' });
    await host.call('updateOrderStatus', { poolId, state: 'READY' });
    await assert.rejects(host.call('updateOrderStatus', { poolId, state: 'COMPLETED' }));
    for (const memberId of group['memberIds']) await host.call('confirmPickup', { poolId, memberId });
    await host.call('updateOrderStatus', { poolId, state: 'COMPLETED' });
    for (const memberId of group['memberIds']) {
      const owner = users.find((candidate) => candidate.uid === memberId)!;
      assert.deepEqual((await getDoc(doc(owner.db, 'carts', memberId))).data()!['items'], {});
    }
    // Completed carts can be edited again using an ordinary action.
    await host.call('changeCart', { productId: 'milk', delta: 1, requestId: crypto.randomUUID() });
  } finally {
    await Promise.all(users.map((member) => deleteApp(member.app)));
    await environment.cleanup();
  }
});
