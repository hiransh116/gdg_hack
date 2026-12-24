# Gemini text and audio cart assistant

AI provider: Gemini only, using the existing Interactions adapter and structured output. No Whisper, browser speech recognizer, external speech API or generated voice replies. Audio is supplied by the user as a recording.

## Try typed input

From the project folder:

```powershell
node --env-file=.env src/chat-cli.ts --text "add 2 Amul milk 500 ml"
```

Review the transcript and matched catalog record. Copy `proposal.id` from the output:

```powershell
node src/chat-cli.ts --confirm "PASTE_PROPOSAL_ID"
node src/chat-cli.ts --show-cart
```

Repeated confirmation of the same proposal does not add again. A changed cart version, expired proposal, unavailable catalog match, missing quantity or multiple matches blocks confirmation. New add requests increment an existing quantity. The prototype caps quantity at 100 packs per product. Proposals expire after 15 minutes.

For a clarification, submit a complete corrected request. This is a stateless add assistant, not a full conversational history system. Remove, replace and set-quantity requests are unsupported. No partial additions occur when one requested item is unresolved.

## Recorded audio

Save a short recording containing an explicit quantity and pack request, then run:

```powershell
node --env-file=.env src/chat-cli.ts --audio "C:\path\request.wav"
```

Accepts WAV, MP3, WebM, OGG and M4A (up to 5 MiB). File signatures and size are checked. Full decoding, verified audio duration, upload access controls and rate limits must be added before exposing a public endpoint. Set GEMINI_CHAT_MODEL in .env if your account's chosen model differs; it must support audio input and structured output. No silent provider substitution occurs if a request fails.

## Catalog and state

`fixtures/assistant-catalog.json` is a small, synthetic demonstration catalog, not verified merchant stock. All prices are unknown. It intentionally contains two milk pack sizes to exercise clarification. Use `--catalog path.json` for a reviewed catalog and `--merchant merchantId` when starting a local cart. Existing local carts cannot switch merchants. Match names/aliases, brand and pack deterministically; no embeddings or model training.

Local state is in gitignored `private-inputs/assistant/state.json`. This CLI uses an exclusive lock and temporary-file replacement. If the process is killed and leaves a lock, verify no command is running before removing that lock. State is for a single local developer, without authentication; do not expose this storage to browsers. Production needs PostgreSQL tables, transactions, ownership checks and idempotency constraints. Keep Gemini keys on the backend.

## Web integration contract

`understandRequest(input, runner)` returns parsed intent or explicit failure. `makeProposal(intent, catalog, state)` creates review rows, each with a matched product or a clarification status. `confirmProposal(state, proposalId, catalog)` returns a new cart state after checks. In a server, load and persist state in one database transaction; bind proposals to the authenticated owner and authoritative merchant/cart. Do not trust client-submitted proposals or catalog records.

Catalog matching does not verify live prices or availability. Cart additions remain shopping requests; host checkout verification and quote approval still apply. Never execute SQL supplied by Gemini or allow it to mutate the database directly.

Tests mock audio responses; a real user recording is needed to verify transcription quality and audio-model availability. Test commands and results must not be presented as general model accuracy.
