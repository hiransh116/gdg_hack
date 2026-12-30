# CartSync

CartSync is a campus-first collaborative shopping pilot with a reference catalogue, carts and pickup pools. It does not place retailer orders. After the host purchases and publishes a receipt, members can reimburse the host with real direct UPI transfers and manually reconcile payments/refunds.

The hosted pilot requires one of four privately approved Google accounts and protects exact custom pickup points. See [privacy/security](docs/privacy-security.md) and the [direct UPI pilot guide](docs/direct-upi-pilot.md). Payment links and locally generated QR codes prefill the host's ID and exact share. Confirmations are explicitly manual. Firebase stays on Spark with billing disabled. The historical Razorpay backend in `payments/` is inactive and not deployed.

## Web app

The Angular app lives in [`web/`](web/). From that directory:

```powershell
npm install
npm start
```

The app uses hosted Firebase Authentication and Firestore on the free Spark plan. Cart, pool, host and pickup actions use Firestore transactions validated by server-enforced rules. Start the web app with `npm --prefix web start`. Follow [Firebase setup](docs/firebase-setup.md) for shared deployment and emulator commands.

## Existing Gemini prototype

The repository also contains TypeScript modules for Gemini-assisted cart requests and shopping-list/cart image extraction. See [`ASSISTANT.md`](ASSISTANT.md) for its local CLI setup, supported behavior, and prototype limitations. Keep Gemini API keys on trusted backend code; never expose them in the browser.

## Suggested next implementation steps

1. Agree on callable interfaces, catalog fields, pool states, and pickup-point contracts.
2. Review the CartSync hosted project configuration with teammates.
3. Validate the hosted access rules and approved catalog before pilot access.
4. Connect the existing Gemini proposal flow to the authoritative catalog and require user confirmation.
5. Add pickup and settlement flows after the multi-user lifecycle works end to end.
