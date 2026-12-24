# Firebase authentication and database

The app uses Google sign-in, Cloud Firestore subscriptions and callable Firebase Functions. The checked-in configuration runs against local Firebase emulators with project ID `demo-cartsync`.

## Local development

Install Node 24 and Java 25 or later. The launcher locates Temurin 25 on Windows automatically. From the repository root, run the following commands once.

```powershell
npm install
npm --prefix functions install
npm --prefix functions run build
npm --prefix web install
```

Start the local backend in one terminal.

```powershell
npm run firebase:start
```

In another terminal, seed the sample catalogue and pickup points and start Angular.

```powershell
npm run firebase:seed
npm --prefix web start
```

Open http://127.0.0.1:4200 and select Continue with Google. The Auth emulator opens a local account chooser. Create a test identity there. Use another browser profile or private window for another member. Local test identities belong to the emulator. Stop the emulators with Ctrl+C so they export their data to the gitignored `.firebase-data` directory. The next launch imports that saved state.

## Data and authorization

- `users/{uid}` stores a private profile. Google identity and session restoration are managed by Firebase Auth.
- `catalog/{id}` stores available products and integer `pricePaise` values. Sample prices are illustrative.
- `pickupPoints/{id}` stores approved public pickup labels.
- `carts/{uid}` stores quantities, version and an optional active group ID.
- `groups/{id}` stores host, members, cart snapshots, authoritative subtotal and pickup confirmations.
- `lobby/{id}` exposes aggregate counts and public pickup details. Membership and cart snapshots stay in group documents.
- `users/{uid}/requests/{requestId}` records cart mutation IDs for retry deduplication.

Firestore Rules deny browser writes. Verified users can read their own profile and cart, shared catalogue and lobby, and groups they belong to. Callables check identity, role, state and input before Admin SDK writes. Cart changes and joins use transactions. Joining locks the cart until the user leaves or the order completes. Only the host can move an order from OPEN to ORDERED to READY to COMPLETED. Completion requires all pickups to be confirmed.

Run the access rules and callable integration checks while the emulators are running.

```powershell
npm run test:firebase
```

## Hosted Firebase project

Create a Firebase project using the team's Google account and register a web app. Enable Google as an Authentication provider, create the default Firestore database in a chosen region, and authorize the app's deployment hostname in Authentication settings. Deploying Functions can require a billing account.

Paste the web app configuration into `web/src/app/firebase.config.ts` and set `useFirebaseEmulators` to `false`. Use project-specific configuration for deployed builds. The Firebase web configuration identifies the project and is intended for browser use. Keep service account credentials and Gemini secrets outside Git.

```powershell
npx firebase login
npx firebase use --add
npm --prefix functions run build
npm --prefix web run build
npx firebase deploy --only firestore,functions,hosting --project YOUR_PROJECT_ID
```

The seed command is deliberately restricted to the emulator. Populate the hosted catalogue and approved pickup points through a trusted administrative workflow before opening it to users.

Cloud deployment is pending creation of the team's Firebase project. This implementation covers authentication, carts, groups, host status and pickup persistence. Demo wallet settlement, payment holds, notification delivery, scheduled expiry jobs, and geospatial eligibility need their own backend workflows. Pool joins already reject expired pools. Pickup distances and fees require independent calculation before a hosted release.
