import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  allocateReceipt,
  bankReference,
  profileInput,
  type UpiAction,
  type UpiEntry,
} from './upi-models.ts';

export async function saveUpiProfile(db: Firestore, user: User, upiId: string, payeeName: string) {
  const profile = profileInput(upiId, payeeName);
  // The caller reauthenticates first. Rules independently require a recent auth_time.
  await runTransaction(db, async (tx) => {
    tx.set(doc(db, 'upiProfiles', user.uid), { ...profile, updatedAt: serverTimestamp() });
  });
}
export async function publishUpiBill(
  db: Firestore,
  user: User,
  poolId: string,
  totalPaise: number,
  imageData: string,
) {
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(imageData) || imageData.length > 240000)
    throw new Error('Receipt must be a compressed JPEG under 180 KB.');
  await runTransaction(db, async (tx) => {
    const [g, p, b] = await Promise.all([
      tx.get(doc(db, 'groups', poolId)),
      tx.get(doc(db, 'upiProfiles', user.uid)),
      tx.get(doc(db, 'upiBills', poolId)),
    ]);
    const group = g.data() as any,
      profile = p.data();
    if (group?.hostId !== user.uid || !['ORDERED', 'READY', 'COMPLETED'].includes(group?.state))
      throw new Error('Only the host can publish a receipt after placing the order.');
    if (b.exists()) throw new Error('This receipt and its payment amounts are already frozen.');
    if (!profile) throw new Error('Save your UPI ID first.');
    const checked = profileInput(profile['upiId'], profile['payeeName']),
      memberAmounts = allocateReceipt(group, totalPaise);
    tx.set(doc(db, 'upiBills', poolId), {
      poolId,
      hostId: user.uid,
      memberIds: group.memberIds,
      ...checked,
      totalPaise,
      memberAmounts,
      method: 'proportional-cart-v1',
      verification: 'MANUAL',
      createdAt: serverTimestamp(),
    });
    tx.set(doc(db, 'upiReceipts', poolId), {
      poolId,
      hostId: user.uid,
      imageData,
      createdAt: serverTimestamp(),
    });
    for (const uid of group.memberIds)
      if (uid !== user.uid && memberAmounts[uid] > 0)
        tx.set(doc(db, 'upiEntries', poolId, 'members', uid), {
          billId: poolId,
          payerId: uid,
          hostId: user.uid,
          amountPaise: memberAmounts[uid],
          status: 'PENDING',
          paymentReference: '',
          refundReference: '',
          refundUpiId: '',
          refundPayeeName: '',
          refundSent: false,
          refundReason: '',
          reviewNote: '',
          revision: 0,
          lastEventId: '',
          verification: 'MANUAL',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
  });
}
export async function updateUpiEntry(
  db: Firestore,
  user: User,
  billId: string,
  payerId: string,
  action: UpiAction,
  input: Record<string, string> = {},
) {
  const ref = doc(db, 'upiEntries', billId, 'members', payerId),
    eventId = doc(collection(ref, 'events')).id;
  await runTransaction(db, async (tx) => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) throw new Error('Payment request missing. Refresh this page.');
    const entry = snapshot.data() as UpiEntry;
    const next: any = {
      ...entry,
      revision: entry.revision + 1,
      lastEventId: eventId,
      updatedAt: serverTimestamp(),
    };
    const host = user.uid === entry.hostId,
      payer = user.uid === entry.payerId;
    let reference = '';
    const note = (input['note'] || '').trim();
    if (note.length > 240) throw new Error('Keep the note within 240 characters.');
    next.reviewNote = note;
    switch (action) {
      case 'SUBMIT_PAYMENT':
        if (!payer || !['PENDING', 'REJECTED'].includes(entry.status))
          throw new Error('This payment is already submitted or confirmed.');
        reference = bankReference(input['reference'] || '');
        next.paymentReference = reference;
        next.status = 'AWAITING_VERIFICATION';
        break;
      case 'APPROVE_PAYMENT':
        if (!host || !['AWAITING_VERIFICATION', 'REJECTED'].includes(entry.status))
          throw new Error('Only the host can approve an unconfirmed payment.');
        next.status = 'PAID';
        break;
      case 'REJECT_PAYMENT':
        if (!host || entry.status !== 'AWAITING_VERIFICATION' || !note)
          throw new Error('Host rejection requires an awaiting payment and a reason.');
        next.status = 'REJECTED';
        break;
      case 'REQUEST_REFUND':
        if ((!host && !payer) || entry.status !== 'PAID' || !note)
          throw new Error('A refund request requires a confirmed payment and a reason.');
        next.status = 'REFUND_PENDING';
        next.refundReason = note;
        if (payer) {
          const p = profileInput(input['upiId'] || '', input['payeeName'] || '');
          next.refundUpiId = p.upiId;
          next.refundPayeeName = p.payeeName;
        }
        break;
      case 'SET_REFUND_DESTINATION': {
        if (!payer || entry.status !== 'REFUND_PENDING' || entry.refundUpiId || entry.refundSent)
          throw new Error('Only the payer can set an unset refund destination.');
        const p = profileInput(input['upiId'] || '', input['payeeName'] || '');
        next.refundUpiId = p.upiId;
        next.refundPayeeName = p.payeeName;
        break;
      }
      case 'CANCEL_REFUND':
        if (!host || entry.status !== 'REFUND_PENDING' || entry.refundSent || !note)
          throw new Error('Only an unsent refund can be cancelled by the host, with a reason.');
        next.status = 'PAID';
        next.refundUpiId = '';
        next.refundPayeeName = '';
        next.refundReason = '';
        break;
      case 'SEND_REFUND':
        if (!host || entry.status !== 'REFUND_PENDING' || entry.refundSent || !entry.refundUpiId)
          throw new Error(
            'Refund needs a payer-confirmed destination and must not already be sent.',
          );
        reference = bankReference(input['reference'] || '');
        next.refundReference = reference;
        next.refundSent = true;
        break;
      case 'CONFIRM_REFUND':
        if (!payer || entry.status !== 'REFUND_PENDING' || !entry.refundSent)
          throw new Error('Only the original payer can confirm receipt of a sent refund.');
        next.status = 'REFUNDED';
        break;
    }
    if (reference)
      tx.set(doc(db, 'upiReferences', reference), {
        billId,
        payerId,
        hostId: entry.hostId,
        kind: action === 'SEND_REFUND' ? 'refund' : 'payment',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      });
    tx.set(ref, next);
    tx.set(doc(ref, 'events', eventId), {
      actorId: user.uid,
      from: entry.status,
      to: next.status,
      action,
      reference,
      note,
      revision: next.revision,
      at: serverTimestamp(),
    });
  });
}
