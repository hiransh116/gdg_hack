# Reference catalog

CartSync is an independent campus pickup demo. The reference catalog in
`data/catalog-reference.json` records Blinkit reference product names, pack
sizes, source prices and matching product photo URLs. The original 70 products
were observed for Kaithal 136027 on 24 December 2026. Additional public product
listings and licensed reference snapshots have an unspecified delivery area.
Each record carries its source URL and provenance. Prices and availability
are not a live merchant feed or a promise to fulfil orders. Product photos
remain owned by their respective owners and load from the source CDN.

The expanded catalog contains 2,779 reference products across 25 consolidated departments,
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

The original sample product IDs are preserved for existing carts and orders.
Unavailable products remain visible and removable. No old item is silently
replaced with a different pack or price.

## PIN-specific observations (31 December 2026)

`data/catalog-kaithal-136027-snapshot.json` contains 400 public category-card
observations in the selected Kaithal area. Only the requested PIN is retained;
no precise delivery address is stored. `tools/import-regional-catalog.mjs`
imports complete source records with a usable matching photo. This added 154
products and refreshed 61 existing products. Incomplete records and mismatched
pack variants are skipped; the import report records these counts. Re-running
the importer is safe and preserves IDs and administrator availability flags.

`regionalStock[PIN]` stores an explicit observed status, timestamp and source
URL. The UI uses it only for the exact selected six-digit PIN, for six hours.
Missing, stale, future-dated or other-PIN observations show “Availability not
verified”. Absence from a page never implies out of stock. Every observation
in this particular snapshot was available; none was fabricated as unavailable.
Tests use explicit unavailable fixtures to verify the sold-out interface.
An observation within a PIN is not a guarantee for every address in that PIN.

The delivery PIN starts at 136027 and stays in memory; it is independent of
the pool pickup location and is not written to user profiles. The UI prevents
adding products explicitly marked unavailable for the selected PIN. This is
a planning aid, not an automated retailer checkout or reservation; the host
must check actual availability and final prices before purchasing externally.
Catalog documents are readable only by authorized team members and remain
unwritable from clients under the existing Firebase rules. Stock refreshes
are reviewed administrator imports, not a background scraper or paid service.

## Expanded subcategory pass

`data/catalog-expanded-136027-snapshot.json` retains 2,313 unique visible
source-card records collected through public subcategory pages for PIN 136027.
`node tools/import-regional-catalog.mjs --expanded` added 2,053 products,
updated 220 existing products, and skipped 27 incomplete or mismatched records.
The resulting catalogue contains 2,779 records with matching source-CDN
images and positive recorded prices. Packs are never guessed or replaced
with a different variant. Department counts range from 15 (oral care) to
308 (oil, ghee and masala); every department has at least 15 products.

Duplicate department labels are consolidated, with original groups retained
as subcategories where appropriate. The Discover page offers a subcategory
selector and searches subcategory names. Older emoji-only sample products
are omitted from ordinary browsing but remain visible when already in the
user's cart, so they can still be removed. No existing cart or order is deleted.

`data/catalog-expanded-import-report.json` records the import outcome and
department counts. `node tools/verify-catalog-images.mjs --regional` checks
the expanded image links and saves the regional image report. To collect
reviewed batches locally, `node tools/catalog-review-server.cjs` serves a
localhost-only review form at `http://127.0.0.1:8765/`. It accepts only the
listed product fields and the requested PIN, never a delivery address or
account credentials. It is a developer utility and is not deployed with the
app. Stop it when finished.

This is still a curated subset, not nearly all of the retailer's changing
inventory. Some subcategory pages returned errors or no complete records;
these were skipped and never interpreted as proof of unavailability.
Full coverage and automatic stock refresh require an authorized product feed.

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
