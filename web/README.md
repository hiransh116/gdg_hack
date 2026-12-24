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
- Demo state is held in memory and resets when the page reloads.

Product names, amounts, pool activity, pickup distances, and delivery-share estimates are illustrative demo data. The app does not authenticate users, persist data, verify walking routes, connect to a merchant, place orders, or handle payments. Firebase integration and trusted server-side group state are future work.
