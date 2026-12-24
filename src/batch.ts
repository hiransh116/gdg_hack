import { createHash } from "node:crypto";
import { extractCart, type ModelRunner } from "./extract.ts";
import type { CartItem, DocumentKind, Draft, ExtractionResult, Issue } from "./types.ts";

export type BatchImage = { bytes: Uint8Array; mimeType: "image/png" | "image/jpeg" };
type Ref = { imageIndex: number; itemIndex: number };
type Candidate = { item: CartItem; sources: Ref[] };
type ImageResult = { imageIndex: number; duplicateOf: number } | { imageIndex: number; extraction: ExtractionResult };
type PossibleOverlap = { candidates: [number, number]; reason: "SIMILAR_NAME" | "MISSING_PACK" | "PRICE_CONFLICT" | "POSSIBLE_CART_OVERLAP" | "AMBIGUOUS_DUPLICATE" };

function sameCartPrices(a: CartItem, b: CartItem): boolean {
  // For one pack only, a displayed unit price and a displayed line total are
  // equivalent evidence. Preserve original fields; never derive new amounts.
  if (a.quantity === 1 && b.quantity === 1) {
    const left = [a.unitPricePaise, a.lineTotalPaise].filter(v => v !== null);
    const right = [b.unitPricePaise, b.lineTotalPaise].filter(v => v !== null);
    return left.length > 0 && right.length > 0 && [...left, ...right].every(v => v === left[0]);
  }
  return (a.unitPricePaise !== null || a.lineTotalPaise !== null)
    && a.unitPricePaise === b.unitPricePaise && a.lineTotalPaise === b.lineTotalPaise;
}

export function normalize(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}.+/-]+/gu, "");
}

function similarity(a: string, b: string): number {
  let row = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j-1]+1, row[j]+1, row[j-1]+Number(a[i-1] !== b[j-1]));
    row = next;
  }
  return 1 - row[b.length] / Math.max(a.length, b.length, 1);
}

export function mergeDrafts(drafts: {imageIndex: number; draft: Draft}[], kind: DocumentKind, confirmOverlap = false) {
  const candidates: Candidate[] = [];
  const overlaps: PossibleOverlap[] = [];
  const merchants = new Map(drafts.map(({imageIndex, draft}) => [imageIndex, draft.observation.merchantLabel]));
  const knownMerchants = new Set([...merchants.values()].filter((v): v is string => !!v).map(normalize));
  const compatibleMerchant = knownMerchants.size <= 1;
  for (const {imageIndex, draft} of drafts) {
    const local = draft.observation.items;
    for (const [itemIndex, item] of local.entries()) {
      const name = normalize(item.name), pack = item.packSize && normalize(item.packSize);
      const matches: {index: number; reason: PossibleOverlap["reason"]; exact: boolean}[] = [];
      for (const [index, candidate] of candidates.entries()) {
        if (candidate.sources.some(ref => ref.imageIndex === imageIndex)) continue;
        const other = candidate.item;
        const otherName = normalize(other.name), otherPack = other.packSize && normalize(other.packSize);
        const equalName = name === otherName;
        if (pack && otherPack && pack !== otherPack) continue;
        if (!equalName && (Math.min(name.length, otherName.length) < 12 || Math.abs(name.length-otherName.length) > 0.08*Math.max(name.length,otherName.length) || similarity(name, otherName) < 0.92)) continue;
        const exact = !!(name && pack && otherPack && equalName && item.unitPricePaise !== null && item.unitPricePaise === other.unitPricePaise && !item.ambiguity && !other.ambiguity);
        const reason = !equalName ? "SIMILAR_NAME" : !pack || !otherPack ? "MISSING_PACK" : item.unitPricePaise !== other.unitPricePaise ? "PRICE_CONFLICT" : kind !== "catalog" ? "POSSIBLE_CART_OVERLAP" : "AMBIGUOUS_DUPLICATE";
        matches.push({index, reason, exact});
      }
      // Only collapse unselected catalog candidates with a unique exact match.
      // Original observations remain available. Cart quantities are never merged.
      const localCount = local.filter(v => normalize(v.name) === name && (v.packSize && normalize(v.packSize)) === pack).length;
      const other = matches.length === 1 ? candidates[matches[0].index].item : undefined;
      const confirmedCartMatch = confirmOverlap && kind === "cart" && other && normalize(other.name) === name && !!pack && pack === (other.packSize && normalize(other.packSize))
        && !item.ambiguity && !other.ambiguity && item.quantity !== null && item.quantity === other.quantity
        && sameCartPrices(item, other);
      if (compatibleMerchant && localCount === 1 && matches.length === 1 && ((kind === "catalog" && matches[0].exact) || confirmedCartMatch)) {
        candidates[matches[0].index].sources.push({imageIndex, itemIndex});
        continue;
      }
      const index = candidates.length;
      candidates.push({item: {...item}, sources: [{imageIndex, itemIndex}]});
      if (compatibleMerchant) for (const match of matches) overlaps.push({candidates: [match.index, index], reason: match.reason});
    }
  }
  return {candidates, overlaps, compatibleMerchant};
}

export async function extractImageBatch(images: BatchImage[], documentKind: DocumentKind, run: ModelRunner, metadata: {source: "fixture" | "gemini"; model: string | null}, capturedAt?: string, onDiagnostic?: (message: string) => void, confirmOverlap = false) {
  if (images.length < 1 || images.length > 6) throw new Error("Provide 1–6 images per batch.");
  const seen = new Map<string, number>();
  const results: ImageResult[] = [];
  const drafts: {imageIndex: number; draft: Draft}[] = [];
  for (const [imageIndex, image] of images.entries()) {
    const hash = createHash("sha256").update(image.bytes).digest("hex");
    const duplicateOf = seen.get(hash);
    if (duplicateOf !== undefined) { results.push({imageIndex, duplicateOf}); continue; }
    seen.set(hash, imageIndex);
    const extraction = await extractCart({documentKind, source: {kind: "image", ...image}, capturedAt}, run, metadata, onDiagnostic);
    results.push({imageIndex, extraction});
    if (extraction.status === "REVIEW_REQUIRED") drafts.push({imageIndex, draft: extraction});
  }
  const {candidates, overlaps, compatibleMerchant} = mergeDrafts(drafts, documentKind, confirmOverlap);
  const incomplete = results.some(result => "extraction" in result && result.extraction.status === "MANUAL_REQUIRED");
  const issues: Issue[] = [{field: "candidates", code: "BATCH_REVIEW_REQUIRED", message: "Confirm all images belong to the same merchant and shopping session, and review candidate products before using them. No checkout total is merged."}];
  if (incomplete) issues.push({field: "images", code: "BATCH_INCOMPLETE", message: "Some images failed. Enter missing items manually or retry before confirming."});
  if (!compatibleMerchant) issues.push({field: "images", code: "MERCHANT_CONFLICT", message: "Merchant labels differ. Keep observations separate and confirm the merchant."});
  if (overlaps.length) issues.push({field: "candidates", code: "POSSIBLE_OVERLAP", message: "Review possible duplicate entries; quantities and prices are not automatically combined."});
  const removed = drafts.reduce((n,d) => n+d.draft.observation.items.length, 0)-candidates.length;
  return {status: drafts.length ? "REVIEW_REQUIRED" as const : "MANUAL_REQUIRED" as const, confirmed: false as const, overlapConfirmedByCaller: confirmOverlap, documentKind, incomplete, images: results, candidates, overlaps, issues,
    stats: {uploadedImages: images.length, processedImages: seen.size, exactDuplicateImages: images.length - seen.size, extractedItems: drafts.reduce((n, d) => n + d.draft.observation.items.length, 0), candidateItems: candidates.length, mergedCatalogEntries: documentKind === "catalog" ? removed : 0, mergedCartEntries: documentKind === "cart" ? removed : 0, unresolvedOverlaps: overlaps.length}};
}
