import { collection, doc, getDoc, getDocs, query, where, type Firestore } from 'firebase/firestore';
export async function personalUpiData(db: Firestore, uid: string) {
  const [profile, bills] = await Promise.all([
    getDoc(doc(db, 'upiProfiles', uid)),
    getDocs(query(collection(db, 'upiBills'), where('memberIds', 'array-contains', uid))),
  ]);
  const records = await Promise.all(
    bills.docs.map(async (b) => {
      const own =
        b.data()['hostId'] === uid
          ? await getDocs(collection(db, 'upiEntries', b.id, 'members'))
          : null;
      const one = own ? null : await getDoc(doc(db, 'upiEntries', b.id, 'members', uid));
      const entries = own ? own.docs : one?.exists() ? [one] : [];
      return {
        billId: b.id,
        bill: b.data(),
        entries: await Promise.all(
          entries.map(async (e) => ({
            payment: e.data(),
            history: (await getDocs(collection(e.ref, 'events'))).docs.map((d) => d.data()),
          })),
        ),
      };
    }),
  );
  return { profile: profile.data() ?? null, records };
}
export async function checkUpiDeletion(db: Firestore, uid: string) {
  const data = await personalUpiData(db, uid);
  if (
    data.records.some((b) =>
      b.entries.some((e) => !['PAID', 'REFUNDED'].includes(e.payment['status'])),
    )
  )
    throw new Error('Resolve direct UPI payments/refunds before deleting your account.');
}
