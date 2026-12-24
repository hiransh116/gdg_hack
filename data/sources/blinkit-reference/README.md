# Blinkit reference listings

These two raw JSON files are copied from the MIT-licensed public repository
[vijaypatel7/blinkit-clone](https://github.com/vijaypatel7/blinkit-clone), commit
`6712d1274f5f707305bd719828708d38d0656ba0`.
The original license is retained in `LICENSE` in this directory.

Source paths:

- `database/mongodb/seed/data/masala-products.json`
- `database/mongodb/seed/data/snacks-products.json`

Only source product names, packs, selling prices, supplied MRPs and product
photo URLs are imported. Generated ratings, review counts, brands, delivery
times, descriptions and stock claims from the source application are not used.
The separate `pdf-products.json` is intentionally excluded: its extraction
script estimates prices for records without a source price.

The prices are historical reference snapshots. The source collection date
and delivery area are unspecified. These files are not a live Blinkit feed.
The source software license does not transfer ownership of third-party
product photographs; those remain on the original product-image CDN.

Run `node tools/import-blinkit-reference.mjs` from the repository root to merge
these records with the existing catalog. `--download` re-fetches the same
pinned source files and license. The importer rejects incomplete rows and
deduplicates names/packs and photos/packs; existing IDs and prices are kept.
