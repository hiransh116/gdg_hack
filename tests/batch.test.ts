import { test } from "node:test";
import assert from "node:assert/strict";
import { extractImageBatch, mergeDrafts } from "../src/batch.ts";
import type { CartItem, Draft } from "../src/types.ts";

const product = (name: string, packSize = "100 g", price = 3000): CartItem => ({name, packSize, quantity: null, unitPricePaise: price, lineTotalPaise: null, ambiguity: null});
const draft = (items: CartItem[], merchantLabel: string | null = "Test merchant"): Draft => ({status: "REVIEW_REQUIRED", source: "fixture", documentKind: "catalog", capturedAt: null, receivedAt: "", model: null, promptVersion: "test", confirmed: false, issues: [], observation: {merchantLabel, currency: "INR", items, observedCharges: {itemSubtotalPaise: null, deliveryFeePaise: null, otherFeesPaise: null, discountPaise: null, totalPayablePaise: null}}});
const merge = (a: CartItem[], b: CartItem[], kind: "catalog" | "cart" = "catalog") => mergeDrafts([{imageIndex:0, draft:draft(a)}, {imageIndex:1, draft:draft(b)}], kind);

test("catalog overlap merges one normalized exact match while retaining provenance", () => {
  const result = merge([product("Milk"), product("Oreo cookies", "120 g")], [product("OREO Cookies", "120g"), product("Bread")]);
  assert.equal(result.candidates.length, 3);
  assert.deepEqual(result.candidates[1].sources, [{imageIndex:0,itemIndex:1},{imageIndex:1,itemIndex:0}]);
});
test("different pack sizes, including decimal sizes, are never collapsed", () => {
  assert.equal(merge([product("Milk", "1.5 L")], [product("Milk", "15 L")]).candidates.length, 2);
});
test("price disagreement and fuzzy spelling are flagged without removing rows", () => {
  const prices = merge([product("Chocolate cookies")], [product("Chocolate cookies", "100 g", 4000)]);
  assert.equal(prices.candidates.length, 2);
  assert.equal(prices.overlaps[0].reason, "PRICE_CONFLICT");
  const fuzzy = merge([product("Chocolate cookies")], [product("Chocolate cookiess")]);
  assert.equal(fuzzy.candidates.length, 2);
  assert.equal(fuzzy.overlaps[0].reason, "SIMILAR_NAME");
});
test("same product with changed quantities stays separate for cart review", () => {
  const result = merge([{...product("Milk"),quantity:1}], [{...product("Milk"),quantity:2}], "cart");
  assert.equal(result.candidates.length, 2);
  assert.equal(result.overlaps[0].reason, "POSSIBLE_CART_OVERLAP");
});
test("multiple occurrences within an image cannot be collapsed", () => {
  assert.equal(merge([product("Milk"),product("Milk")], [product("Milk")]).candidates.length, 3);
  assert.equal(merge([product("Milk")], [product("Milk"),product("Milk")]).candidates.length, 3);
});
test("known different merchants prevent catalog merge", () => {
  const result = mergeDrafts([{imageIndex:0,draft:draft([product("Milk")],"A")},{imageIndex:1,draft:draft([product("Milk")],"B")}], "catalog");
  assert.equal(result.compatibleMerchant, false);
  assert.equal(result.candidates.length, 2);
});
test("byte-for-byte repeat avoids a model call, and failed input stays incomplete", async () => {
  const image = {bytes: new Uint8Array([137,80,78,71,13,10,26,10]), mimeType:"image/png" as const};
  const invalid = {...image,bytes:new Uint8Array([0])};
  let calls = 0;
  const result = await extractImageBatch([image,image,invalid], "catalog", async () => {calls++; return JSON.stringify(draft([product("Milk")]).observation);}, {source:"fixture",model:null});
  assert.equal(calls, 1);
  assert.equal(result.stats.exactDuplicateImages, 1);
  assert.equal(result.incomplete, true);
  assert.equal(result.confirmed,false);
});

test("confirmed cart overlap preserves quantity and rejects changed values", () => {
  const a = {...product("Paneer"), quantity: 1, lineTotalPaise: 3000};
  const run = (b: CartItem) => mergeDrafts([{imageIndex:0,draft:draft([a])},{imageIndex:1,draft:draft([b])}], "cart", true);
  const result = run({...a});
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].item.quantity, 1);
  assert.equal(result.candidates[0].sources.length, 2);
  assert.equal(run({...a,quantity:2}).candidates.length, 2);
  assert.equal(run({...a,lineTotalPaise:4000}).candidates.length, 2);
});

test("one-pack price evidence can differ in field without losing provenance", () => {
  const a = {...product("Paneer"),quantity:1};
  const b = {...a,unitPricePaise:null,lineTotalPaise:3000};
  const result = mergeDrafts([{imageIndex:0,draft:draft([a])},{imageIndex:1,draft:draft([b])}],"cart",true);
  assert.equal(result.candidates.length,1);
  assert.equal(result.candidates[0].sources.length,2);
  assert.equal(result.candidates[0].item.lineTotalPaise,null);
});
