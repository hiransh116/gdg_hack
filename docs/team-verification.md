# Four-member account, cart and pool checks

The checks use four independent Firebase client applications with Google-style
credentials accepted only by the local Authentication emulator. Firestore uses
the deployed application's transaction code and the repository security rules.
No teammate credentials or production carts/orders are used or changed.

## Run locally

Start the Firebase Auth and Firestore emulators with `npm run firebase:start`.
Then run `npm run test:spark` from the repository root. This runs the security
and capacity checks followed by the four-member scenario, sequentially.
Run `npm test -- --watch=false` inside `web` for the frontend regressions.

## Verified behavior

- Four distinct authenticated identities have separate six-product carts.
- Signing out blocks private reads; signing back in restores the same cart.
- A user cannot read another user's cart or change a host-only order status.
- Three members can join the host's pool concurrently. All four listeners see
  the same membership, subtotal and order state.
- Joining locks each cart. Leaving unlocks that member's cart; rejoining works.
- The host can mark ordered and ready, confirm each pickup, and complete only
  after all pickups are confirmed. Completion clears and unlocks all four carts.
- Capacity, idempotent requests, unknown products, forged quantities, negative
  cart lines, subtotal tampering and locked-cart mutations remain checked.
- A product becoming unavailable can still be decreased and removed from an
  existing cart; it cannot be increased or included in a new pool quote.

## Corrections

Popup sign-in now uses Firebase's current authenticated user for actions,
avoiding a race with the Angular auth-state signal. Account subscriptions
ignore callbacks from previous sessions. Unavailable product metadata stays
available to the cart, and security rules allow only a genuine decrease of an
existing cart line when stock validation would otherwise reject removal.
The pool page uses the cart's pool ID while waiting for the group snapshot,
preventing a null-reference error during live subscription updates.

The live Firebase Google provider, client configuration, hosted domain and auth
domain were also checked read-only. Actual Google OAuth popup/consent flows for
the four teammates were not exercised; each teammate signs in independently.
