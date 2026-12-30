import { deleteUser, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';
import { personalUpiData, checkUpiDeletion } from './upi-privacy';
export async function exportAccount(db: Firestore, user: User, orders: any[], payments: any[]) {
  const [profile, cart, pins, directUpi] = await Promise.all([
    getDoc(doc(db, 'users', user.uid)),
    getDoc(doc(db, 'carts', user.uid)),
    getDocs(query(collection(db, 'privatePickupPoints'), where('createdBy', '==', user.uid))),
    personalUpiData(db, user.uid),
  ]);
  const data = {
    exportedAt: new Date().toISOString(),
    identity: { uid: user.uid, email: user.email, displayName: user.displayName },
    profile: profile.data(),
    cart: cart.data(),
    pickupPoints: pins.docs.map((d) => ({ id: d.id, ...d.data() })),
    orders: orders.map((g) => ({
      id: g.id,
      state: g.state,
      myItems: g.memberCarts?.[user.uid],
      subtotalPaise: g.subtotalPaise,
    })),
    payments,
    directUpi,
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cartsync-my-data.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function deleteAccount(db: Firestore, user: User) {
  const [cart, groups, pins, receipts, payments] = await Promise.all([
    getDoc(doc(db, 'carts', user.uid)),
    getDocs(query(collection(db, 'groups'), where('memberIds', 'array-contains', user.uid))),
    getDocs(query(collection(db, 'privatePickupPoints'), where('createdBy', '==', user.uid))),
    getDocs(collection(db, 'users', user.uid, 'requests')),
    getDocs(query(collection(db, 'paymentIntents'), where('uid', '==', user.uid))),
  ]);
  if (
    cart.data()?.['activeGroupId'] ||
    groups.docs.some((g) => !['COMPLETED', 'CANCELLED'].includes(g.data()['state']))
  )
    throw new Error('Leave or complete active pools before deleting your account.');
  if (
    payments.docs.some(
      (p) => !['refunded', 'failed', 'settled', 'cancelled'].includes(p.data()['state']),
    )
  )
    throw new Error('Resolve pending payments or refunds with support before deletion.');
  await checkUpiDeletion(db, user.uid);
  for (const group of groups.docs)
    await updateDoc(group.ref, {
      [`memberCarts.${user.uid}`]: { items: {}, subtotalPaise: 0 },
      updatedAt: serverTimestamp(),
    });
  if (cart.exists()) await deleteDoc(cart.ref);
  const refs = [
    ...receipts.docs.map((d) => d.ref),
    ...pins.docs.flatMap((d) => [d.ref, doc(db, 'pickupPoints', d.id)]),
    doc(db, 'users', user.uid),
  ];
  if ((await getDoc(doc(db, 'upiProfiles', user.uid))).exists())
    refs.push(doc(db, 'upiProfiles', user.uid));
  for (let i = 0; i < refs.length; i += 200) {
    const batch = writeBatch(db);
    refs.slice(i, i + 200).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
  await deleteUser(user);
}
