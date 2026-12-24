# Reference catalog

CartSync is an independent campus pickup demo. The reference catalog in
`data/catalog-reference.json` records public Blinkit product names, pack sizes,
indicative prices and matching product photo URLs. The observed delivery area
was Kaithal 136027 on 24 December 2026. Prices and availability are not a live
merchant feed or a promise to fulfil orders. Product photos remain owned by
their respective owners and load from the source CDN.

The current import contains 70 products across six categories. An earlier
browser session captured more records but reset before their full data could
be saved. Only recovered records with matching source photos are published.
Full live inventory needs an authorized, location-specific catalog feed.

The original six sample product IDs are preserved for existing carts and
orders. They are hidden from browsing unless already in the user's cart;
no old item is silently replaced with a different pack or price.

## Publishing reviewed data

Run `node tools/publish-catalog.cjs cartsync-hacksync-7f26` from the repository
after signing in with Firebase CLI. The publisher validates the full file,
merges only `bl-` prefixed catalog documents in batches, and reads them back
to verify photos and prices. It keeps credentials outside the repository.
It never deletes existing catalog documents or changes active carts.
The normal emulator seed also imports this file so local development shows
the same reference catalog.

Each shared demo cart supports six distinct products, with up to 100 of each.
This bounds Firestore security-rule document lookups. Any approved catalog ID
can be used; rules independently validate availability, merchant, quantity,
and catalog prices. Search, category filtering, sorting and 24-item pages work
across the expanded catalog. The original local Functions backend remains a
legacy comparison path; the deployed app uses the validated Spark actions.
