# CartSync

CartSync is a campus-first collaborative shopping prototype. Students can explore a shared catalogue, build a cart, and discover nearby public pickup pools. The current web experience uses illustrative catalogue, pool, fee, and price data and does not place real orders or take payments.

The hosted pilot now requires one of four privately approved Google accounts and protects exact custom pickup points. See [privacy/security](docs/privacy-security.md). A server-side Razorpay integration is included under `payments/`, with live collection disabled pending merchant/Route approval, provider testing and trusted backend deployment. See the [activation and release checklist](docs/payments-setup.md) for KYC, secrets, Firebase, webhooks, refunds and host-transfer setup.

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
