# Firebase authentication and database

The app uses Google sign-in, Cloud Firestore subscriptions and callable Firebase Functions. Its default configuration uses the hosted `cartsync-hacksync-7f26` project on Spark, with Functions running locally on port 5002. Billing is disabled. Firestore is the free default Standard database in `nam5` (US multi-region).

## Current free setup

Run these commands from the repository root to start the backend and frontend in separate terminals.

```powershell
npm --prefix functions run build
npm run firebase:local-backend
```

```powershell
npm --prefix web start
```

Sign in with Google at http://127.0.0.1:4200. Auth sessions and database records are hosted by Firebase. Cart writes and order actions require this laptop's Functions process to be running. The local backend uses the Firebase CLI account's credentials, held outside the repository. Its endpoints listen on loopback.

Google sign-in is enabled, and localhost and 127.0.0.1 are authorized. Sample catalog items and approved public pickup labels are saved in Firestore. Users can create pools from the app. The project has no hosted Functions deployment. Stay on Spark and deploy database rules independently when needed.

```powershell
npx firebase deploy --only firestore --project cartsync-hacksync-7f26
```

## Fully local emulator testing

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

For a fully local frontend, use a `demo-cartsync` web configuration and set auth and firestore emulator flags to true and functionsPort to 5001 in `web/src/app/firebase.config.ts`. This is separate from the default hosted-data configuration. Stop the emulators with Ctrl+C so they export their data to the gitignored `.firebase-data` directory. The next launch imports that saved state.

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

## Additional hosted deployment

The team's Firebase project and web app are already created. Hosting the Functions backend would require a billing upgrade and remains outside the current free setup.

The public web app configuration is in `web/src/app/firebase.config.ts`. The Firebase web configuration identifies the project and is intended for browser use. Keep service account credentials and Gemini secrets outside Git.

```powershell
npx firebase login
npx firebase use --add
npm --prefix functions run build
npm --prefix web run build
npx firebase deploy --only firestore --project cartsync-hacksync-7f26
```

The default seed command is restricted to the emulator. The hosted seed requires an explicit `--hosted` flag and the CartSync project environment. Use a trusted administrative workflow for hosted catalog changes.

This implementation covers authentication, carts, groups, host status and pickup persistence. Demo wallet settlement, payment holds, notification delivery, scheduled expiry jobs, and geospatial eligibility need their own backend workflows. Pool joins already reject expired pools. Pickup distances and fees require independent calculation before a hosted release.
