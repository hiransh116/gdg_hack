# Direct UPI: four-member pilot

The active app uses real, direct personal UPI reimbursement. The host pays the retailer first; members reimburse the host after reviewing a receipt. CartSync does not hold money, debit accounts, execute automatic payouts or independently verify bank transfers. No gateway account or business-registration field is required by this implementation. Participants' bank/UPI terms still apply; this restricted expense-sharing pilot is not approval to operate a public payment-aggregation service.

## Use the workflow

1. Sign in with an approved Google account and open **Payments**. Save your actual UPI ID and payee name under **Your private UPI details**. Saving requires Google reauthentication. Syntax checks do not verify ownership. Only you can read the profile; publishing a receipt shares its frozen payee with that pool. Updating a profile changes future receipts only.
2. Create/join a pool as usual. The host pays for the external retailer order and marks it Ordered in My orders. Joining a pool collects no money.
3. Under **Publish a purchase receipt**, choose the ordered pool, enter the actual final total including fees/discounts, and upload a readable image. Redact addresses, phone numbers and unrelated information first. The browser strips metadata and compresses it locally; the preview must remain legible. Confirm the purchase attestation before publishing. No AI or external receipt-upload service is called in this flow.
4. Review calculated shares. Each non-host pays `floor(receiptTotalPaise × memberCartSubtotalPaise / poolCartSubtotalPaise)`; the host takes the remaining paise, including rounding. Shares always sum exactly to the receipt total. This is **proportional allocation using saved cart values**, not item-by-item receipt reconciliation. Agree on this method in your group; catalogue prices remain reference data. Receipt, payee and amounts are immutable after publication. If a published bill is wrong, contact the project owner before anyone pays; do not fabricate another record to hide it.
5. Members review the private receipt and exact amount. **Pay with UPI** generates a local QR and `upi://pay` link with payee ID/name, exact INR amount, request reference and note. Compatible Google Pay, PhonePe, Paytm and other apps can handle it subject to device/bank restrictions. Personal-account links may be blocked or amounts ignored by some apps: scan the QR or copy the displayed ID and exact amount into your official UPI app. Check the beneficiary name and amount before authorizing. Never enter a UPI PIN or OTP into CartSync.
6. After completing the transfer in the UPI app, return and choose **Already paid? Submit reference**. Enter the completed transaction's **12-digit bank UPI reference / RRN / UTR**, not its longer app-specific ID. The QR request reference is not the bank reference. Opening or cancelling a link never changes status; a typed reference is only a claim.
7. The host checks their own bank statement for the correct credit, amount and reference, then approves manually or rejects with a reason. A rejection does not reverse a bank transfer. Check with the host before paying again; they can approve a previously rejected claim after finding the credit. Screenshots and typed references alone are insufficient.

## Status meanings

| Status | Meaning |
| --- | --- |
| Pending | Receipt-backed request exists; no payment claimed |
| Awaiting Verification | Payer submitted a reference; host has not confirmed credit |
| Paid | Host manually attests that the credit reached their account |
| Rejected | Host could not approve the claim; no bank reversal implied |
| Refund Pending | Full refund requested or reported sent; payer has not acknowledged receipt |
| Refunded | Original payer manually attests that the refund reached their account |

Paid and Refunded are **never independently bank-verified**. No PSP status API, bank callback, SMS scraping or credential collection is used. CartSync cannot prevent out-of-app duplicate transfers, reverse money or guarantee that another member will refund it.

## Manual refunds

Either party can request a full-share refund of a Paid contribution with a reason. Only the original payer can supply the refund UPI ID/name; the host cannot redirect it. That destination is frozen. Correct mistakes by cancelling the unsent request with a reason, then requesting it again.

The host uses **Open refund UPI / QR** and authorizes the real return transfer in their own app. Opening that link confirms nothing. After checking the bank debit, the host records the refund's distinct 12-digit bank reference. Status stays Refund Pending. Only the original payer can mark Refunded after checking their account credit. Sent refunds cannot be cancelled in CartSync. Missing/incorrect transfers need the parties' bank/UPI support and the project owner. This pilot supports full-share refunds; partial refunds, disputed reversals and reference corrections need a separately reviewed workflow.

## Privacy and enforcement

- `upiProfiles/{uid}` is owner-only, with recent-auth writes. `upiBills/{poolId}` contains the immutable total, payee and shares and is readable only by that pool's members.
- `upiReceipts/{poolId}` is a private compressed JPEG, retrieved only on demand by relevant members, without a public URL. Maximum 240,000 data-URL characters (less than 180 KB image data). Its image field is excluded from indexes. A host-uploaded image is not independent proof of a purchase.
- `upiEntries/{poolId}/members/{uid}` is readable only by that payer and the host. Rules enforce immutable identities/amounts, role-specific transitions and no self-approval. Members cannot edit others' payments; hosts cannot set payer refund destinations or acknowledge receipt for them.
- Every change atomically creates an append-only `events` entry with actor, old/new state, action, note, reference, revision and server timestamp. Payer/host can read that history. Clients cannot edit/delete events, bills or receipts.
- `upiReferences/{12-digit-reference}` is an immutable global claim across payments and refunds. Concurrent reuse has at most one winner. Claim, status and event writes are atomic. Client reference lookup/listing is denied. Rejected references stay reserved; rare legitimate bank-reference collisions require owner review, not an invented replacement.
- Existing four-account claim restrictions, cart privacy and exact-location protection remain. Project administrators retain privileged data access; this is not end-to-end encryption. App Check is initialized before Auth/Firestore and remains in monitoring pending real-device checks. Security rules independently enforce access.
- Personal exports include relevant UPI records/history. Deletion checks unresolved reimbursements and removes the private profile; shared receipts, frozen payee addresses, references and audit history remain for reconciliation. This is disclosed in Privacy. Agree a pilot retention/review policy; no hidden financial-record purge is scheduled.

## Free plan and tests

Hosting/Auth/Firestore use Spark with billing disabled. No Functions, Cloud Run, Storage bucket, paid subscription or gateway account is provisioned. Storage for Firebase requires billing, so bounded images live in Firestore instead: [Firebase Storage requirements](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024). Free quotas can still interrupt service; quota exhaustion must not trigger an upgrade. Any change requiring charges needs prior user approval. CartSync adds no payment-service charge; participants' own bank terms remain applicable.

With the Firebase emulators running, execute `npm run test:upi`, `npm run test:spark`, `npm --prefix web test -- --watch=false` and `npm --prefix web run build`. Tests cover exact rounding, actual QR encode/decode, four-member payment/refund lifecycle, duplicate races, stale-auth denial, role/privacy attacks, receipt/amount tampering, fake independent-verification claims and audit immutability. UI tests confirm QR opening does not mark paid and approval requires attestation.

Automated tests use synthetic emulator data and perform **no real bank transaction**. All four members must check receipt readability and actual QR/deep-link behavior on their devices, then perform an agreed low-value reimbursement/refund in their own UPI apps before relying on the pilot. Verify recipient names, amounts, cancellations and confirmation on both devices. [Google's UPI guidance](https://developers.google.com/pay/india/api/android/in-app-payments) also warns that an app response alone is not proof of correct payment.

The historical `payments/` Razorpay server is inactive, not started/deployed, and not used by this flow. Its older setup guide is superseded for this pilot.
