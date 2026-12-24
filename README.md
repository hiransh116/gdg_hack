# CartSync

CartSync is a campus-first collaborative shopping prototype. Students can explore a shared catalogue, build a cart, and discover nearby public pickup pools. The current web experience uses illustrative catalogue, pool, fee, and price data and does not place real orders or take payments.

## Web app

The Angular app lives in [`web/`](web/). From that directory:

```powershell
npm install
npm start
```

The app now uses Firebase Authentication, Firestore subscriptions and callable Functions for carts, pools and host actions. Start and seed the local Firebase emulators before using the web app. Follow [Firebase setup](docs/firebase-setup.md) for commands and hosted project configuration.

## Existing Gemini prototype

The repository also contains TypeScript modules for Gemini-assisted cart requests and shopping-list/cart image extraction. See [`ASSISTANT.md`](ASSISTANT.md) for its local CLI setup, supported behavior, and prototype limitations. Keep Gemini API keys on trusted backend code; never expose them in the browser.

## Suggested next implementation steps

1. Agree on callable interfaces, catalog fields, pool states, and pickup-point contracts.
2. Create the team's hosted Firebase project and configure its public web app settings.
3. Validate the hosted access rules and approved catalog before pilot access.
4. Connect the existing Gemini proposal flow to the authoritative catalog and require user confirmation.
5. Add pickup and settlement flows after the multi-user lifecycle works end to end.
