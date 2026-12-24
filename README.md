# CartSync

CartSync is a campus-first collaborative shopping prototype. Students can explore a shared catalogue, build a cart, and discover nearby public pickup pools. The current web experience uses illustrative catalogue, pool, fee, and price data and does not place real orders or take payments.

## Web app

The Angular app lives in [`web/`](web/). From that directory:

```powershell
npm install
npm start
```

Open the local URL printed by Angular CLI. The current UI is a frontend demo: cart and pool changes live in browser memory and reset on refresh. Firebase authentication, Firestore persistence, trusted group transactions, and live merchant data are not connected yet.

## Existing Gemini prototype

The repository also contains TypeScript modules for Gemini-assisted cart requests and shopping-list/cart image extraction. See [`ASSISTANT.md`](ASSISTANT.md) for its local CLI setup, supported behavior, and prototype limitations. Keep Gemini API keys on trusted backend code; never expose them in the browser.

## Suggested next implementation steps

1. Agree on callable interfaces, catalog fields, pool states, and pickup-point contracts.
2. Connect Firebase Auth and Firestore using emulator-backed development and restrictive rules.
3. Move pool joins and order state transitions into validated callable functions with atomic claims and idempotency.
4. Connect the existing Gemini proposal flow to the authoritative catalog and require user confirmation.
5. Add pickup and settlement flows after the multi-user lifecycle works end to end.
