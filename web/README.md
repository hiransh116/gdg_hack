# CartSync web demo

Responsive Angular UI for exploring the seeded catalogue, building a sample cart, joining sample pickup pools, and viewing joined pools under My orders.

## Start locally

```powershell
npm install
npm start
```

Angular CLI prints the local URL after startup.

## Current behavior

- Search and filter the sample product catalogue.
- Add and remove sample products; see the estimated demo total in the cart dock.
- Browse nearby pickup pools and join once per pool.
- See joined pools on the My orders screen.
- Google authentication restores sessions, and carts and group membership synchronize through Firestore.

The checked-in configuration uses hosted Auth and Firestore on Spark. Cart and order transactions are validated by Firestore rules. See the [Firebase setup guide](../docs/firebase-setup.md) for deployment and emulator checks. Product prices remain sample values. Walking routes, merchant connections, and payment settlement require further integration.
