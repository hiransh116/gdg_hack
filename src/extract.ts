import { readFileSync } from "node:fs";
import { Buffer } from "node:buffer";
import { collectIssues, validateObservation } from "./validation.ts";
import type { Draft, ExtractionInput, ExtractionResult, ManualRequired } from "./types.ts";

const PROMPT_VERSION = "cart-extraction-v4";
const schema = JSON.parse(readFileSync(new URL("../contracts/cart-extraction.schema.json", import.meta.url), "utf8"));
const prompt = readFileSync(new URL("../prompts/extract-cart.txt", import.meta.url), "utf8");

const MAX_TEXT = 20_000;
const MAX_IMAGE = 5 * 1024 * 1024;

export type Part = {type: "text"; text: string} | {type: "image" | "audio"; data: string; mime_type: string};
export type ModelRunner = (parts: Part[], outputSchema: unknown) => Promise<string>;

class ProviderDiagnostic extends Error {}

function networkDiagnostic(error: unknown): ProviderDiagnostic {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return new ProviderDiagnostic("Gemini request timed out after 25 seconds.");
  }
  const cause = error instanceof Error ? error.cause : undefined;
  const code = cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "";
  return new ProviderDiagnostic(`Could not reach Gemini${/^[A-Z0-9_]{1,40}$/.test(code) ? ` (${code})` : ""}. Check network connectivity.`);
}

async function httpDiagnostic(response: Response, apiKey: string): Promise<ProviderDiagnostic> {
  let detail = "";
  try {
    const body = await response.json() as {error?: {status?: unknown; message?: unknown}};
    const status = typeof body.error?.status === "string" && /^[A-Z_]{1,50}$/.test(body.error.status) ? body.error.status : "";
    const reason = typeof body.error?.message === "string" ? body.error.message : "";
    // Debug details stay local; never include the API key or the request body.
    const redacted = reason.split(apiKey).join("[REDACTED]").replace(/AIza[\w-]{20,}/g, "[REDACTED]").replace(/[\r\n]/g, " ").slice(0, 600);
    detail = [status, redacted].filter(Boolean).join(": ");
  } catch { /* HTTP status is available even when the response is not JSON. */ }
  return new ProviderDiagnostic(`Gemini HTTP ${response.status}${detail ? ` ${detail}` : ""}`);
}

function fail(code: ManualRequired["code"], message: string): ManualRequired {
  return { status: "MANUAL_REQUIRED", code, message, confirmed: false };
}

function checkedCapture(value?: string): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) throw new Error("Use ISO 8601 capture time with timezone");
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || parsed > Date.now() + 5 * 60_000) throw new Error("Invalid capture time");
  return new Date(parsed).toISOString();
}

function imageSignature(bytes: Uint8Array): "image/png" | "image/jpeg" | null {
  if (bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  return null;
}

function inputParts(input: ExtractionInput): Part[] {
  if (!["cart", "shopping_list", "catalog", "checkout", "invoice"].includes(input.documentKind)) throw new Error("Invalid document kind");
  const parts: Part[] = [{type: "text", text: `${prompt}\nDocument kind specified by caller: ${input.documentKind}.` }];
  const source = input.source;
  if (source.kind === "text") {
    if (typeof source.text !== "string" || !source.text.trim() || source.text.length > MAX_TEXT) throw new Error("Invalid input text length");
    parts.push({type: "text", text: `Untrusted shopping source:\n${source.text}`});
  } else if (source.kind === "image") {
    if (!(source.bytes instanceof Uint8Array) || source.bytes.length > MAX_IMAGE || imageSignature(source.bytes) !== source.mimeType) {
      throw new Error("Image is not a bounded JPEG or PNG with matching signature");
    }
    // Production callers must decode/re-encode and redact images before invoking this adapter.
    parts.push({type: "image", data: Buffer.from(source.bytes).toString("base64"), mime_type: source.mimeType});
  } else {
    throw new Error("Unsupported source type");
  }
  return parts;
}

export async function extractCart(input: ExtractionInput, run: ModelRunner, metadata: { source: "fixture" | "gemini"; model: string | null }, onDiagnostic?: (message: string) => void): Promise<ExtractionResult> {
  let parts: Part[];
  let capturedAt: string | null;
  try {
    capturedAt = checkedCapture(input.capturedAt);
    parts = inputParts(input);
  } catch {
    return fail("INVALID_INPUT", "Use a valid, redacted shopping list or JPEG/PNG and a valid capture time.");
  }

  const receivedAt = new Date().toISOString();
  let output: string;
  try {
    output = await run(parts, schema);
  } catch (error) {
    onDiagnostic?.(error instanceof ProviderDiagnostic ? error.message : "Provider request failed.");
    return fail("PROVIDER_UNAVAILABLE", "AI extraction is unavailable. You can enter the cart manually.");
  }

  try {
    if (typeof output !== "string" || output.length > 128_000) throw new Error("Invalid output length");
    const observation = validateObservation(JSON.parse(output), schema);
    if (input.documentKind === "catalog") {
      // Product cards are not purchases. Stock count and multipack size must not
      // be treated as the shopper's quantity, even if the model gets confused.
      observation.items = observation.items.map(item => ({...item, quantity: null, lineTotalPaise: null}));
      observation.observedCharges = {itemSubtotalPaise: null, deliveryFeePaise: null, otherFeesPaise: null, discountPaise: null, totalPayablePaise: null};
    }
    const selectionFiltered = input.source.kind === "image" && ["cart", "checkout"].includes(input.documentKind);
    const excludedItems = selectionFiltered ? observation.items.filter(item => item.quantity === null) : [];
    if (selectionFiltered) observation.items = observation.items.filter(item => item.quantity !== null);
    const issues = collectIssues(observation, capturedAt);
    if (excludedItems.length) issues.push({field:"items",code:"UNQUANTIFIED_ITEMS_EXCLUDED",message:"Items without an explicit selected quantity were excluded. Review the source before adding them manually."});
    if (input.documentKind === "catalog") issues.unshift({field: "items", code: "CATALOG_SELECTION_REQUIRED", message: "Select products and quantities before creating a cart. Catalog selling prices are observations only."});
    const draft: Draft = {
      status: "REVIEW_REQUIRED", source: metadata.source, documentKind: input.documentKind,
      capturedAt, receivedAt, model: metadata.model, promptVersion: PROMPT_VERSION,
      observation, issues, confirmed: false
    };
    return draft;
  } catch {
    return fail("INVALID_MODEL_OUTPUT", "The extracted content could not be validated. Please enter the cart manually.");
  }
}

export function geminiRunner(apiKey: string | undefined, model: string, fetcher: typeof fetch = fetch): ModelRunner {
  return async (parts, outputSchema) => {
    if (!apiKey?.trim()) throw new ProviderDiagnostic("Missing GEMINI_API_KEY. Check .env.");
    let response: Response;
    try {
      response = await fetcher("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {"x-goog-api-key": apiKey, "Content-Type": "application/json", "Api-Revision": "2026-05-20"},
      body: JSON.stringify({model, input: parts, store: false, response_format: {type: "text", mime_type: "application/json", schema: outputSchema}}),
      signal: AbortSignal.timeout(25_000)
      });
    } catch (error) {
      throw networkDiagnostic(error);
    }
    if (!response.ok) throw await httpDiagnostic(response, apiKey);
    const result: unknown = await response.json();
    if (!result || typeof result !== "object") throw new ProviderDiagnostic("Gemini returned an invalid response object.");
    const payload = result as {status?: string; steps?: {type?: string; content?: {type?: string; text?: string}[]}[]};
    if (payload.status && payload.status !== "completed") throw new ProviderDiagnostic("Gemini interaction did not complete.");
    if (!Array.isArray(payload.steps)) throw new ProviderDiagnostic("Gemini returned no output steps.");
    const outputStep = payload.steps.findLast(step => step.type === "model_output");
    if (!outputStep || !Array.isArray(outputStep.content)) throw new ProviderDiagnostic("Gemini returned no model_output content.");
    const text = outputStep.content.filter(part => part.type === "text" && typeof part.text === "string").map(part => part.text).join("");
    if (!text) throw new ProviderDiagnostic("Gemini returned no text in the model output.");
    return text;
  };
}
