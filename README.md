# CartSync ML — Day 1

Merchant-independent AI document extraction for CartSync. The first milestone is a local TypeScript function and command line demo, ready for the web team to wrap in a Firebase Cloud Function. There is no database, matching engine, model training, merchant integration, or payment processing here.

## Run the offline demo first

Install Node.js 24 or newer, then open PowerShell in this folder:

```powershell
npm test
npm run demo
```

No dependency installation or API key is needed for these commands. The fixture demo returns **synthetic expected JSON**, not a real Gemini prediction. See `fixtures/sample-cart.txt` and `fixtures/sample-cart.expected.json`. Tests cover validation, manual fallback and a mocked transport, not model accuracy.

## Make the first real Gemini request

1. Get a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey). Select a model supporting structured output and image input that is available in your account; `gemini-3.5-flash-lite` is the configurable default used here.
2. Copy `.env.example` to `.env`, open it in your editor, and fill in `GEMINI_API_KEY`. Do not paste the secret in chat or commit this file.
3. Run the synthetic text example first (the following `--captured-at` is illustrative; use the real observation time for real carts):

```powershell
node --env-file=.env src/cli.ts --text fixtures/sample-cart.txt --kind cart --captured-at (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
```

4. For a real screenshot, crop out addresses, phone numbers, names, order IDs and payment details first. Use a redacted PNG/JPEG that you have permission to send to Gemini. The prototype checks the signature and size; production upload decoding, re-encoding and redaction must happen before calling the module.

```powershell
node --env-file=.env src/cli.ts --image .\private-inputs\cart.png --kind cart
```

For a product listing screenshot (products with `ADD` buttons), use `--kind catalog`. It extracts candidate product cards, but all selected quantities, line totals and checkout charges remain null. A displayed pack of 2 is a pack description, not the shopper's selected quantity.

If the source is WebP, crop out any personal details and re-encode to PNG with the included Pillow tool. The example crop removes the top 17% and the left 23% of the screenshot; adjust both fractions to the actual picture and visually review the PNG before sending it.

```powershell
python tools/prepare_catalog_image.py private-inputs/catalog.webp private-inputs/catalog.png --top 0.17 --left 0.23
node --env-file=.env src/cli.ts --image private-inputs/catalog.png --kind catalog --debug
```

If the API fails or returns an invalid structure, the function returns `MANUAL_REQUIRED`. Do not replace unknown fields with zero. Set the actual capture timestamp only when known and confirmed by the user; otherwise the draft explicitly flags it missing.

### Multiple overlapping screenshots

Repeat `--image` (maximum six images per request). Use only redacted images from the same shopping session and merchant:

```powershell
node --env-file=.env src/cli.ts --image private-inputs/catalog1.png --image private-inputs/catalog1-overlap.png --image private-inputs/catalog1.png --kind catalog --debug
```

The batch adapter skips byte-identical uploads (SHA-256), processes distinct images independently, and consolidates only unique exact normalized catalog candidates with matching pack and price. All original observations and source indexes remain available. Similar names, conflicting prices, missing pack sizes and potential cart overlaps are flagged for manual review rather than silently deleting or adding quantities. Batch results contain no combined checkout total; confirm the merchant, session and all candidates. Different known merchant labels prevent merging. `incomplete: true` indicates a failed image and blocks confirmation. Fuzzy matching is a human-review hint, not trained ML.

To troubleshoot with the synthetic fixture, use `--debug` to show the HTTP error or network failure (the API key is redacted):

```powershell
node --env-file=.env src/cli.ts --text fixtures/sample-cart.txt --debug
```

## What to inspect in the result

- `observation`: merchant label, observed currency, item name, pack, quantity, unit/line price, and charge breakdown.
- `issues`: missing values and inconsistencies found by deterministic checks.
- `capturedAt`: declared observation time, separate from `receivedAt` (server time).
- `confirmed: false`: every extraction is a draft even if all structural checks pass. The user or host must verify actual evidence before a quote is approved.

## Module layout

| File | Purpose |
| --- | --- |
| `contracts/cart-extraction.schema.json` | Shared model output schema |
| `prompts/extract-cart.txt` | Merchant-independent, visible-facts-only extraction instructions |
| `src/types.ts` | TypeScript interfaces for the web team |
| `src/validation.ts` | Runtime shape validation and deterministic discrepancy flags |
| `src/extract.ts` | Model adapter and local draft builder |
| `src/cli.ts` | Local text/image demo |
| `tests/extract.test.ts` | Offline tests |

Gemini uses the documented Interactions REST endpoint, with an API timeout and `store: false`. No automatically repeated calls or model tools. The synthetic text fixture was successfully extracted with `gemini-3.5-flash-lite` during the initial live smoke test; image inputs must still be tested on redacted examples before integration.

Developer references: [structured output](https://ai.google.dev/gemini-api/docs/structured-output), [image understanding](https://ai.google.dev/gemini-api/docs/image-understanding), and [Interactions API](https://ai.google.dev/gemini-api/docs/interactions).

## Next milestone

Collect 12–20 varied cart screenshots/list examples with permission, manually label the expected items and prices, and measure actual Gemini extraction precision, recall, price accuracy and latency on a held-out subset. Then reuse extraction in `checkout` mode and add item reconciliation. Costs and final quote approvals remain the responsibility of deterministic application logic and human verification.

For cart screenshots you have verified are overlapping views of the same cart, add `--confirm-overlap`. This keeps one copy only when name, pack, quantity and price fields agree exactly after normalization. Original image extractions remain in `images`. Conflicts stay separate for review; quantities are never summed. `mergedCartEntries` reports removed repeats. The draft still requires quote review.
