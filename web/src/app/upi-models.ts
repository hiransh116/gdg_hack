export type UpiStatus =
  'PENDING' | 'AWAITING_VERIFICATION' | 'PAID' | 'REJECTED' | 'REFUND_PENDING' | 'REFUNDED';
export const UPI_LABELS: Record<UpiStatus, string> = {
  PENDING: 'Pending',
  AWAITING_VERIFICATION: 'Awaiting Verification',
  PAID: 'Paid',
  REJECTED: 'Rejected',
  REFUND_PENDING: 'Refund Pending',
  REFUNDED: 'Refunded',
};
export interface UpiProfile {
  upiId: string;
  payeeName: string;
}
export interface UpiBill extends UpiProfile {
  id: string;
  poolId: string;
  hostId: string;
  memberIds: string[];
  totalPaise: number;
  memberAmounts: Record<string, number>;
  createdAt?: any;
}
export interface UpiEntry {
  billId: string;
  payerId: string;
  hostId: string;
  amountPaise: number;
  status: UpiStatus;
  paymentReference: string;
  refundReference: string;
  refundUpiId: string;
  refundPayeeName: string;
  refundSent: boolean;
  refundReason: string;
  reviewNote: string;
  revision: number;
  lastEventId: string;
  verification: 'MANUAL';
  createdAt?: any;
  updatedAt?: any;
}
export type UpiAction =
  | 'SUBMIT_PAYMENT'
  | 'APPROVE_PAYMENT'
  | 'REJECT_PAYMENT'
  | 'REQUEST_REFUND'
  | 'SET_REFUND_DESTINATION'
  | 'CANCEL_REFUND'
  | 'SEND_REFUND'
  | 'CONFIRM_REFUND';
export function profileInput(upiId: string, payeeName: string): UpiProfile {
  const profile = { upiId: upiId.trim().toLowerCase(), payeeName: payeeName.trim() };
  if (!/^[a-z0-9._-]{2,100}@[a-z0-9.-]{2,64}$/.test(profile.upiId))
    throw new Error(
      'Enter a valid UPI ID such as name@bank. Format validation does not verify ownership.',
    );
  if (
    profile.payeeName.length < 2 ||
    profile.payeeName.length > 80 ||
    /[\r\n\t\x00-\x1f]/.test(profile.payeeName)
  )
    throw new Error('Enter the payee name (2–80 characters).');
  return profile;
}
export function bankReference(input: string): string {
  const value = input.trim();
  if (!/^\d{12}$/.test(value))
    throw new Error(
      'Enter the 12-digit bank UPI reference (RRN/UTR), not an app-specific transaction ID.',
    );
  return value;
}
export function rupeesToPaise(input: string): number {
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(input.trim()))
    throw new Error('Enter a receipt total with at most two decimal places.');
  const [whole, fraction = ''] = input.trim().split('.');
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (result < 100 || result > 10000000)
    throw new Error('Receipt total must be between ₹1 and ₹1,00,000.');
  return result;
}
export function allocateReceipt(group: any, totalPaise: number): Record<string, number> {
  if (!Number.isSafeInteger(totalPaise) || totalPaise < 100 || totalPaise > 10000000)
    throw new Error('Invalid receipt total.');
  const ids: string[] = group.memberIds;
  if (
    !Array.isArray(ids) ||
    !ids.includes(group.hostId) ||
    new Set(ids).size !== ids.length ||
    ids.length > 5
  )
    throw new Error('Invalid pool membership.');
  const base = group.subtotalPaise;
  if (
    !Number.isSafeInteger(base) ||
    base <= 0 ||
    base > 100000000 ||
    ids.reduce((n, id) => n + (group.memberCarts?.[id]?.subtotalPaise ?? 0), 0) !== base
  )
    throw new Error('This pool no longer has complete cart allocation data.');
  const amounts: Record<string, number> = {};
  let others = 0;
  for (const id of ids)
    if (id !== group.hostId) {
      const weight = group.memberCarts[id].subtotalPaise;
      if (!Number.isSafeInteger(weight) || weight < 0) throw new Error('Invalid cart subtotal.');
      amounts[id] = Math.floor((totalPaise * weight) / base);
      others += amounts[id];
    }
  amounts[group.hostId] = totalPaise - others;
  return amounts;
}
export function upiLink(
  profile: UpiProfile,
  amountPaise: number,
  reference: string,
  note: string,
): string {
  const p = profileInput(profile.upiId, profile.payeeName);
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > 10000000)
    throw new Error('Invalid payment amount.');
  const values = {
    pa: p.upiId,
    pn: p.payeeName,
    am: (amountPaise / 100).toFixed(2),
    cu: 'INR',
    tr: reference.slice(0, 80),
    tn: note.slice(0, 80),
  };
  return (
    'upi://pay?' +
    Object.entries(values)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('&')
  );
}
