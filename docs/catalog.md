# Reference catalog

CartSync is an independent campus pickup demo. The reference catalog in
`data/catalog-reference.json` records Blinkit reference product names, pack
sizes, source prices and matching product photo URLs. The original 70 products
were observed for Kaithal 136027 on 24 December 2026. Additional public product
listings and licensed reference snapshots have an unspecified delivery area.
Each record carries its source URL and provenance. Prices and availability
are not a live merchant feed or a promise to fulfil orders. Product photos
remain owned by their respective owners and load from the source CDN.

The expanded catalog contains 572 reference products across 26 categories,
up from 70. It includes snacks, spices, drinks, chocolates, personal care,
cleaning products, baby care, oral care, instant food, ice creams and stationery.
This is a curated subset of Blinkit's inventory. Full live inventory needs an
authorized, location-specific catalog feed.

The licensed raw snack and spice snapshots are bundled in
`data/sources/blinkit-reference/` with their MIT license and source attribution.
Only recorded names, packs, prices, supplied MRPs and photo URLs are imported.
The source repository's separate PDF-derived catalog is excluded because its
generator estimates missing prices. Generated ratings, review counts, delivery
times, descriptions and brand guesses are excluded as well.

`data/catalog-public-listings.json` retains the additional public listing
records. `data/catalog-import-report.json` records deduplication and rejected
rows. `data/catalog-image-report.json` records the last image-link check.

Run `node tools/import-blinkit-reference.mjs` to reproduce the merge. Adding
`--download` fetches the same pinned source commit. Existing product IDs,
names, packs and prices are preserved; duplicates and incomplete rows are
skipped. Run `node tools/verify-catalog-images.mjs` to check the image URLs,
and `node --test tests/catalog-import.test.mjs` for catalog validation.

The original six sample product IDs are preserved for existing carts and
orders. They are hidden from browsing unless already in the user's cart;
no old item is silently replaced with a different pack or price.

## Publishing reviewed data

Run `node tools/publish-catalog.cjs cartsync-hacksync-7f26` from the repository
after signing in with Firebase CLI. The publisher validates the full file,
merges only approved `bl-` catalog documents in batches, and reads them back
to verify photos and prices. It keeps credentials outside the repository.
Direct source IDs use `bl-<product ID>`. Reference snapshots without a source
product ID use stable `bl-ref-<hash>` identifiers; no Blinkit IDs are invented.
It never deletes existing catalog documents or changes active carts.
The normal emulator seed also imports this file so local development shows
the same reference catalog.

Each shared demo cart supports six distinct products, with up to 100 of each.
This bounds Firestore security-rule document lookups. Any approved catalog ID
can be used; rules independently validate availability, merchant, quantity,
and catalog prices. Search, category filtering, sorting and 24-item pages work
across the expanded catalog. The original local Functions backend remains a
legacy comparison path; the deployed app uses the validated Spark actions.
