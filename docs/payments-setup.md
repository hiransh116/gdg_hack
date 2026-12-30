# Razorpay payments: activation and release checklist

**Historical / inactive:** The restricted pilot now uses [direct personal UPI reimbursement](direct-upi-pilot.md). This Razorpay integration is not used/deployed. Do not enable it as a shortcut: current Route eligibility includes turnover and underlying-payee requirements, not merely KYC. See [current eligibility](https://razorpay.com/docs/payments/route/faqs). The notes below are retained for implementation history only.

**Current deployment:** Firebase Hosting/Auth/Firestore remain on Spark with billing disabled. Live payment collection is OFF (`paymentsApiUrl=''`, backend defaults to `PAYMENTS_MODE=disabled`). The old simulated wallet/top-ups have been removed. Joining a pool does not collect money. No provider account, live keys, bank accounts or payment backend have been activated by this change.

`payments/` contains the trusted API, durable Firestore jobs, Razorpay adapter and reconciliation worker. `web/` contains hosted UPI Checkout and personal transaction history. This is implementation for provider testing, not a certification that the business is approved or a substitute for a production security/financial review. Automated tests use an injected provider double only inside test files. Production has no fake-success adapter.

## 1. Merchant account and approvals you must complete

1. Register at [Razorpay Dashboard](https://dashboard.razorpay.com/) under the correct legal entity and business model. Describe CartSync accurately: members contribute toward a pooled purchase, a host orders from an external retailer, unused collections are refunded. Obtain written approval for this collection-and-transfer model and permitted holding period. Do not describe the app as an escrow service unless your provider/legal arrangements authorize that.
2. Complete the exact KYC tasks shown for your entity: legal/business name, PAN and requested entity registration documents, authorized signatory identity/address, contact details, operating address and settlement account proof. Complete CKYC consent, DigiLocker or Video KYC when requested. Requirements depend on entity and risk review; do not submit invented company details. Complete bank verification and wait for the dashboard to show activation. See [merchant setup](https://razorpay.com/docs/payments/set-up).
3. Supply a real website with business identity/contact, products/service description, pricing and fee disclosures, terms, privacy, cancellation/refund timelines and support/escalation process. The current prototype/reference catalog is not an authoritative retailer integration. Agree who is responsible for product availability, delivery, disputes and chargebacks. Publish reviewed policies before collecting money.
4. Enable UPI Intent/QR and automatic capture under the approved Payment Gateway configuration. Test the actual methods available to your account; do not collect UPI PINs in CartSync. See [Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps).
5. Request **Razorpay Route** approval. A standard gateway account alone cannot transfer contributions to arbitrary personal accounts. Onboard each eligible host as a Linked Account with required KYC, beneficiary verification and consent. Create/activate its Route product configuration. The server checks the fetched product's `activation_status='activated'`. See [Linked Accounts](https://razorpay.com/docs/payments/route/linked-account) and [Route API](https://razorpay.com/docs/api/payments/route).
6. Confirm gateway fees, Route fees, tax, refund funding, payout timing and reserves with Razorpay. Firebase Spark being free does not remove provider fees or guarantee free backend hosting. A full customer refund may require additional merchant balance when processing fees are not returned. Maintain a funded reserve and alerts. The backend refuses host release if the approved contribution cannot cover the transfer after returned fee/tax fields; verify the exact fee semantics against your account before launch.

Never send API secrets, service-account private keys, PAN documents or bank details in chat, GitHub or browser configuration. Enter them directly into the provider/hosting secret manager.

## 2. Keep test and live infrastructure separate

Create a dedicated Firebase project ending in `-test`, or use `demo-cartsync` emulators, for test payments. Use its Auth users, claims, Firestore data and App Check registration. **Do not point test payments at the live CartSync database.** The API enforces a `demo-`/`-test` project name in test mode. Use separate backend deployments, domains, service identities, Razorpay test/live API keys and webhook secrets.

For local setup from the repository root:

```powershell
npm run firebase:start
npm --prefix payments ci
```

Copy `payments/.env.example` privately to `payments/.env`. Fill it using your secret manager or local untracked environment:

| Setting | Required value |
| --- | --- |
| `PAYMENTS_MODE` | `test` for provider testing; `live` only after release approval |
| `FIREBASE_PROJECT_ID` | Dedicated test project / `demo-cartsync`; live uses `cartsync-hacksync-7f26` |
| `GOOGLE_APPLICATION_CREDENTIALS` | Path to a private server credential file, or omit when using workload identity |
| `ALLOWED_ORIGIN` | Exact frontend origin, e.g. the HTTPS test frontend; one per deployment |
| `RAZORPAY_KEY_ID` | Matching `rzp_test_…` or `rzp_live_…` key ID |
| `RAZORPAY_KEY_SECRET` | Matching server-only API secret |
| `RAZORPAY_WEBHOOK_SECRET` | Separate secret chosen for that environment's webhook |
| `REQUIRE_APP_CHECK` | `true` for live; may be `false` only for local emulator testing |
| `LIVE_RELEASE_APPROVED` | Keep `false`; set `true` only after completing this checklist |

Local emulator-only tests can also set `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080` and `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`. Live mode rejects either variable. Run `npm --prefix payments start` after filling `.env`. No secrets are needed for `npm --prefix payments test` while Firestore emulator is running; these are state/concurrency tests, not actual Razorpay sandbox acceptance.

The API accepts only the configured HTTPS browser origin (including a test frontend). For localhost development, use a local HTTPS proxy and an isolated test configuration; do not weaken live CORS or App Check. `GET /health` reports mode without secrets.

## 3. Firebase and trusted hosting configuration

- Keep Firebase Hosting/Auth/Firestore on Spark. Deploy only Hosting and rules. Firebase Functions deployment requires [Blaze](https://firebase.google.com/docs/functions/faq-and-troubleshooting); this change does not deploy functions or enable billing.
- Host `payments/` on a trusted HTTPS Node 24 service that supports durable scheduled jobs, outbound Razorpay/Firebase calls, secret storage, health monitoring and alerts. `payments/Dockerfile` builds the API. Run `node worker.mjs` with the same secrets using a reliable scheduler **every minute**, preventing overlapping scheduler invocations where practical. Job claims are transactional and tolerate overlap. A sleeping free service cannot guarantee timely refunds; verify the provider's current limits and do not promise zero operational cost.
- Use a dedicated least-privilege service identity for Firestore access, Firebase Auth token/revocation checks and App Check verification. Prefer workload identity over downloaded keys; never use the Firebase CLI owner's personal credential in a deployed server. Restrict IAM/console membership, enable MFA on project/GitHub/merchant accounts, rotate secrets, and keep sanitized operational logs. The SDK's Admin access bypasses Firestore rules, so the service is part of the trust boundary.
- Configure the private four-person roster with `node tools/secure-team.cjs <private-roster.json> --apply`. Roster JSON has `emails` and `adminEmail`; keep it outside Git. This sets `cartsyncTeam`, opaque `cartsyncPickupTag`, and one `cartsyncAdmin` claim. Re-run after account deletion/recreation. An owner cannot approve their own host quote or payout; privately grant a second independent approved team member the admin role if that person will review owner-hosted pools. Preserve other claims when changing roles. Do not grant every member admin automatically.
- The web app has a registered reCAPTCHA Enterprise App Check public key with hosted domains only. It is initially **monitoring**, not Firestore enforcement. Verify real tokens from all four devices in Firebase App Check metrics, then enforce Firestore protection in the console. Keep production debug tokens out of source. The payment server requires App Check in live mode. Register separate test app/domain keys; adding a production debug bypass is not a test strategy. Respect free attestation quotas; billing remains disabled.
- Set `paymentsApiUrl` in `web/src/app/firebase.config.ts` to the trusted HTTPS API only after test acceptance. It is blank now. The public Firebase API key, app ID, public App Check site key and Checkout key ID are identifiers; authorization remains on the server/rules. Never put a Razorpay key secret into this file.
- Enable Firestore TTL cleanup for `paymentRateLimits.expiresAt` only if your plan supports it without paid services; otherwise remove expired rate-limit docs with the private worker maintenance process. Do not add automatic deletion of unsettled financial records. Decide legally required financial retention and backup policies with your provider/adviser before launch.

## 4. Webhooks and server-owned workflow

Configure separate test/live Dashboard webhooks to `https://<api>/webhooks/razorpay`, using the matching webhook secret. Subscribe to `payment.captured`, `order.paid`, `refund.created`, `refund.processed`, `refund.failed`, `transfer.processed`, and `transfer.failed` where offered. Configure automatic capture. Check the current event names supported by your account. Standard Checkout uses UPI Intent/QR as supported; the backend does not trust a browser success message.

Every browser API call uses `Authorization: Bearer <Firebase ID token>` and `X-Firebase-AppCheck: <token>`. Only verified approved team members are accepted; administrative routes additionally require `cartsyncAdmin`. Financial documents are client read-only; provider identifiers/jobs/approval evidence stay in server-only collections.

1. Members build and join an OPEN pool. Joining is initially cart reservation, not successful payment. An independent admin verifies the real merchant's current quote and submits `POST /admin/quote` with `{poolId,quote:{evidence,validUntil,members:[{uid,amountPaise,hostAmountPaise}]}}`. Evidence is a short private reference, not a public invoice URL with personal data. All amounts are integer paise. `amountPaise-hostAmountPaise` must explicitly fund disclosed fees/reserves, not hidden charges. The quote freezes membership and expires within 15 minutes and before the pool deadline. Clients can no longer join, leave or mark that paid pool ordered; cancellation uses the payment API.
2. Each member opens `/wallet` and pays their verified contribution. `POST /checkout` calculates the amount from the frozen server quote and reuses the same Razorpay Order. The browser cannot submit an amount, payout destination or paid status. Checkout signatures and raw-body webhook signatures use the official SDK. The server independently fetches the canonical captured payment and validates order, amount and INR before marking captured. Reconciliation finds missed webhooks from the Order's payments.
3. Once everyone is captured, the pool becomes funded. An independent admin verifies actual external order placement and its merchant proof, then calls `POST /admin/approve-order` with `{poolId,proof}`. The host cannot self-approve. A valid proof reference is an **operator attestation**, not automatic verification of an external retailer order; retailer API integration/fraud review is still required for unattended production operation. The server checks host Route activation and available funds, atomically marks ORDERED and queues host transfers. It does not trust pickup PINs or a host UI status click for releasing money.
4. A trusted admin must privately configure `paymentHosts/{uid}` as `{mode,approved:true,accountId,routeProductId}` only after provider onboarding and bank verification. The app never accepts beneficiary details or account IDs from a member payment request. Changing a destination requires independent review and revalidation before release.
5. `POST /cancel` with `{poolId}` is available to the host/admin before order approval. The worker also cancels unpaid/unordered expired quotes. Both queue full refunds of captured payments to their original source. The worker recovers cancellations after a crash and refunds late/extra captures. Refund state remains pending until provider API confirmation; bank posting time is external. Cancellation after an approved order requires operator/provider dispute handling and Route reversals, not automatic new refunds against already transferred money.
6. Transfer `processed` means transferred to the Linked Account (`transferred` in history), **not confirmed credit to a host's bank account**. Confirm final settlement in Razorpay's settlement records and reconcile bank references. Do not label a transfer as bank-settled just because the transfer API accepted it. Full bank-settlement event handling, post-order reversals/disputes, retention policy, public legal policies and provider sandbox acceptance remain required before a live release.

## 5. Duplicate prevention and operations

There is one intent per `(mode,poolId,uid)`. Firestore claims a create-order request before calling Razorpay; a lost create response blocks new orders pending operator reconciliation. Job claims persist before sending money. Webhooks and captured payment IDs are deduplicated, and jobs use stable references/notes. Transaction callbacks return claim results so Firestore retries cannot accidentally send twice.

**Do not blindly retry money movement after a timeout.** Such jobs become `reconcile_required`; the worker queries provider refunds/transfers by original payment and job reference. If the outcome is absent, failed or ambiguous, an operator must inspect the Razorpay Dashboard/API and reconcile, then make a documented recovery decision. The API does not assume every Razorpay endpoint supports an idempotency header. There is no automatic retry of an uncertain debit. Monitor `sending`, `creating`, `reconcile_required`, `operator_required`, refund failures, worker errors and unpaid expired pools. Alert a responsible operator; this repository does not provision an alerting account.

Audit access to server-only `paymentSecrets`, `paymentOrders`, `paymentReceipts`, `paymentJobs`, `paymentHosts` and `paymentEvents`. These are denied to browser clients. User-readable `paymentIntents` contain only their amounts, pool, mode and status. Do not store complete raw webhook/provider payloads or bank/KYC documents in those public-readable records.

## 6. Acceptance before enabling live

Run frontend build/tests, `npm run test:spark`, and `npm --prefix payments test` with emulators. Then perform actual Razorpay **test-mode** acceptance with your account: mobile UPI/QR support, declined/authorized/captured states, app closure, missed/duplicate webhooks, simultaneous checkout, mismatched signatures/amounts, expiration, complete refunds, activated/rejected hosts, partial payout failures, lost provider responses, refunds with insufficient balance, worker restarts and bank-settlement reconciliation. Test from all four real browsers. Current automated tests do not exercise your future Razorpay account or bank.

Only after merchant/Route approval, published policies, independent review, completed sandbox tests, reliable worker/alerts, reserves and verified App Check: configure live secrets and live Firebase project, set `LIVE_RELEASE_APPROVED=true`, connect the live API URL and deploy the frontend. Perform a controlled low-value live acceptance with explicit payer/beneficiary authorization. This change performs no real transaction and leaves live payment collection disabled.
