import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { extractCart, geminiRunner } from "../src/extract.ts";
import type { CartObservation, ExtractionInput } from "../src/types.ts";

const expected: CartObservation = JSON.parse(readFileSync(new URL("../fixtures/sample-cart.expected.json", import.meta.url), "utf8"));
const input: ExtractionInput = {documentKind: "cart", source: {kind: "text", text: "Synthetic cart with milk and bread"}, capturedAt: "2026-12-21T12:00:00+05:30"};
const meta = {source: "fixture" as const, model: null};
const fixtureRunner = (result: unknown) => async () => JSON.stringify(result);

test("valid observed cart becomes an unconfirmed editable draft", async () => {
  const result = await extractCart(input, fixtureRunner(expected), meta);
  assert.equal(result.status, "REVIEW_REQUIRED");
  if (result.status !== "REVIEW_REQUIRED") return;
  assert.deepEqual(result.observation, expected);
  assert.equal(result.capturedAt, "2026-12-21T06:30:00.000Z");
  assert.equal(result.confirmed, false);
  assert.equal(result.issues.length, 0);
});

test("unknown price, capture time and fees stay unknown and are flagged", async () => {
  const data = structuredClone(expected);
  data.items[0].unitPricePaise = null;
  data.observedCharges.deliveryFeePaise = null;
  const result = await extractCart({...input, capturedAt: undefined}, fixtureRunner(data), meta);
  assert.equal(result.status, "REVIEW_REQUIRED");
  if (result.status !== "REVIEW_REQUIRED") return;
  assert.equal(result.observation.items[0].unitPricePaise, null);
  assert.equal(result.observation.observedCharges.deliveryFeePaise, null);
  assert.ok(result.issues.some(i => i.code === "MISSING_UNIT_PRICE"));
  assert.ok(result.issues.some(i => i.code === "MISSING_CHARGE"));
  assert.ok(result.issues.some(i => i.code === "MISSING_CAPTURE_TIME"));
});

test("mismatched checkout math is flagged, not corrected by the model adapter", async () => {
  const data = structuredClone(expected);
  data.observedCharges.totalPayablePaise = 9999;
  data.items[0].lineTotalPaise = 7000;
  const result = await extractCart(input, fixtureRunner(data), meta);
  assert.equal(result.status, "REVIEW_REQUIRED");
  if (result.status !== "REVIEW_REQUIRED") return;
  assert.ok(result.issues.some(i => i.code === "TOTAL_MISMATCH"));
  assert.ok(result.issues.some(i => i.code === "LINE_TOTAL_MISMATCH"));
  assert.ok(result.issues.some(i => i.code === "SUBTOTAL_MISMATCH"));
  assert.equal(result.observation.observedCharges.totalPayablePaise, 9999);
});

test("invalid types, negative prices and unknown extra keys fail closed", async () => {
  const negative = structuredClone(expected);
  negative.items[0].unitPricePaise = -1;
  const fractional = structuredClone(expected);
  fractional.items[0].quantity = 1.5;
  for (const bad of [negative, fractional, {...expected, confirmed: true}, {...expected, currency: "USD"}]) {
    const result = await extractCart(input, fixtureRunner(bad), meta);
    assert.equal(result.status, "MANUAL_REQUIRED");
    if (result.status === "MANUAL_REQUIRED") assert.equal(result.code, "INVALID_MODEL_OUTPUT");
  }
});

test("malformed JSON and a provider failure return manual entry", async () => {
  const bad = await extractCart(input, async () => "not json", meta);
  const unavailable = await extractCart(input, async () => {throw new Error("rate limit");}, meta);
  assert.equal(bad.status, "MANUAL_REQUIRED");
  assert.equal(unavailable.status, "MANUAL_REQUIRED");
  if (unavailable.status === "MANUAL_REQUIRED") assert.equal(unavailable.code, "PROVIDER_UNAVAILABLE");
});

test("invalid input does not call Gemini", async () => {
  let called = false;
  const invalid: ExtractionInput = {documentKind: "cart", source: {kind: "image", bytes: new Uint8Array([1,2,3]), mimeType: "image/png"}};
  const result = await extractCart(invalid, async () => {called = true; return "{}";}, meta);
  assert.equal(result.status, "MANUAL_REQUIRED");
  assert.equal(called, false);
});

test("HTTP adapter sends structured schema, disables interaction storage and reads final output only", async () => {
  const mockFetch: typeof fetch = async (url, options) => {
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/interactions");
    const body = JSON.parse(String(options?.body));
    assert.equal(body.store, false);
    assert.equal(body.response_format.mime_type, "application/json");
    assert.equal(body.response_format.schema.type, "object");
    assert.ok(body.input[0].text.includes("untrusted"));
    return new Response(JSON.stringify({status: "completed", steps: [{type: "thought", content: [{type: "text", text: "not output"}]}, {type: "model_output", content: [{type: "text", text: JSON.stringify(expected)}]}]}), {status: 200});
  };
  const result = await extractCart(input, geminiRunner("dummy-test-key", "fixture-model", mockFetch), {source: "gemini", model: "fixture-model"});
  assert.equal(result.status, "REVIEW_REQUIRED");
  if (result.status === "REVIEW_REQUIRED") assert.deepEqual(result.observation, expected);
});

test("provider error diagnostic identifies HTTP failure without printing the API key", async () => {
  const secret = "dummy-secret-key";
  const mockFetch: typeof fetch = async () => new Response(JSON.stringify({error: {status: "INVALID_ARGUMENT", message: `Invalid schema for ${secret}`}}), {status: 400});
  const diagnostics: string[] = [];
  const result = await extractCart(input, geminiRunner(secret, "fixture-model", mockFetch), {source: "gemini", model: "fixture-model"}, text => diagnostics.push(text));
  assert.equal(result.status, "MANUAL_REQUIRED");
  assert.match(diagnostics[0], /HTTP 400 INVALID_ARGUMENT/);
  assert.ok(!diagnostics[0].includes(secret));
});

test("catalog product cards never become selected cart quantities or checkout totals", async () => {
  const result = await extractCart({...input, documentKind: "catalog"}, fixtureRunner(expected), meta);
  assert.equal(result.status, "REVIEW_REQUIRED");
  if (result.status !== "REVIEW_REQUIRED") return;
  assert.ok(result.observation.items.every(item => item.quantity === null && item.lineTotalPaise === null));
  assert.ok(Object.values(result.observation.observedCharges).every(amount => amount === null));
  assert.equal(result.observation.items[0].unitPricePaise, expected.items[0].unitPricePaise);
  assert.ok(result.issues.some(issue => issue.code === "CATALOG_SELECTION_REQUIRED"));
});

test("cart screenshot drops unquantified items but preserves bill amounts and explicit counts", async () => {
  const data = structuredClone(expected);
  data.items[0].quantity = null;
  const imageInput: ExtractionInput = {documentKind:"checkout",source:{kind:"image",bytes:new Uint8Array([137,80,78,71,13,10,26,10]),mimeType:"image/png"}};
  const result = await extractCart(imageInput,fixtureRunner(data),meta);
  assert.equal(result.status,"REVIEW_REQUIRED");
  if(result.status!=="REVIEW_REQUIRED")return;
  assert.equal(result.observation.items.length,data.items.length-1);
  assert.ok(result.observation.items.every(item=>item.quantity!==null));
  assert.deepEqual(result.observation.observedCharges,data.observedCharges);
  assert.ok(result.issues.some(issue=>issue.code==="UNQUANTIFIED_ITEMS_EXCLUDED"));
});
