import type { CartObservation, Issue } from "./types.ts";

// The JSON schema sent to Gemini and checked here is the one shape definition.
type Schema = {
  type: string | string[];
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: Schema;
};

const MAX_ITEMS = 100;
const MAX_QUANTITY = 1_000;
const MAX_PAISE = 100_000_000; // prototype safety bound: INR 10 lakh
const MAX_TEXT_LENGTH = 256;

export function validateShape(value: unknown, schema: Schema, path = "cart"): void {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  if (value === null && types.includes("null")) return;
  if (types.includes("string") && typeof value === "string") {
    if (!value.trim() || value.length > MAX_TEXT_LENGTH) throw new Error(`${path}: invalid string length`);
    return;
  }
  if (types.includes("integer") && typeof value === "number" && Number.isSafeInteger(value)) {
    if (value < 0 || value > MAX_PAISE) throw new Error(`${path}: number out of bounds`);
    return;
  }
  if (types.includes("array") && Array.isArray(value) && schema.items) {
    if (value.length > MAX_ITEMS) throw new Error(`${path}: too many items`);
    value.forEach((item, index) => validateShape(item, schema.items!, `${path}[${index}]`));
    return;
  }
  if (types.includes("object") && value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const fields = schema.properties ?? {};
    for (const field of schema.required ?? []) {
      if (!Object.hasOwn(record, field)) throw new Error(`${path}.${field}: missing required field`);
    }
    for (const [key, item] of Object.entries(record)) {
      if (!Object.hasOwn(fields, key)) {
        if (schema.additionalProperties === false) throw new Error(`${path}: unexpected field`);
        continue;
      }
      validateShape(item, fields[key], `${path}.${key}`);
    }
    return;
  }
  throw new Error(`${path}: wrong type`);
}

export function validateObservation(raw: unknown, schema: Schema): CartObservation {
  validateShape(raw, schema);
  const cart = raw as CartObservation;
  for (const item of cart.items) {
    if (item.quantity !== null && (item.quantity < 1 || item.quantity > MAX_QUANTITY)) {
      throw new Error("Item quantity is out of bounds");
    }
  }
  if (cart.currency !== null && !/^[A-Z]{3}$/.test(cart.currency)) {
    throw new Error("Currency must be a three-letter uppercase code or null");
  }
  if (cart.currency !== "INR") {
    const hasMoney = cart.items.some(i => i.unitPricePaise !== null || i.lineTotalPaise !== null)
      || Object.values(cart.observedCharges).some(v => v !== null);
    if (hasMoney) throw new Error("Paise amounts require explicit INR currency");
  }
  return cart;
}

export function collectIssues(cart: CartObservation, capturedAt: string | null): Issue[] {
  const issues: Issue[] = [];
  const add = (field: string, code: string, message: string) => issues.push({field, code, message});
  if (!cart.merchantLabel) add("merchantLabel", "MISSING_MERCHANT", "Confirm the merchant manually.");
  if (cart.currency !== "INR") add("currency", "CURRENCY_UNCONFIRMED", "Only confirmed INR observations are supported by the prototype.");
  if (!capturedAt) add("capturedAt", "MISSING_CAPTURE_TIME", "Supply or confirm when these prices were observed.");
  if (!cart.items.length) add("items", "NO_ITEMS", "No purchase items could be extracted.");
  cart.items.forEach((item, i) => {
    const prefix = `items[${i}]`;
    if (!item.packSize) add(`${prefix}.packSize`, "MISSING_PACK", "Confirm the pack size or mark it not applicable.");
    if (item.quantity === null) add(`${prefix}.quantity`, "MISSING_QUANTITY", "Enter the number of packs.");
    if (item.unitPricePaise === null) add(`${prefix}.unitPricePaise`, "MISSING_UNIT_PRICE", "Enter an observed unit price; never assume zero.");
    if (item.ambiguity) add(prefix, "AMBIGUOUS_ITEM", "Review this item against the source.");
    if (item.quantity !== null && item.unitPricePaise !== null && item.lineTotalPaise !== null
      && item.quantity * item.unitPricePaise !== item.lineTotalPaise) {
      add(`${prefix}.lineTotalPaise`, "LINE_TOTAL_MISMATCH", "Quantity, unit price and displayed line total differ. Check discounts or price type.");
    }
  });
  const charges = cart.observedCharges;
  for (const [field, value] of Object.entries(charges)) {
    if (value === null) add(`observedCharges.${field}`, "MISSING_CHARGE", "Verify this amount manually; unknown is not zero.");
  }
  if (cart.items.length && cart.items.every(i => i.lineTotalPaise !== null) && charges.itemSubtotalPaise !== null) {
    const subtotal = cart.items.reduce((sum, item) => sum + item.lineTotalPaise!, 0);
    if (subtotal !== charges.itemSubtotalPaise) add("observedCharges.itemSubtotalPaise", "SUBTOTAL_MISMATCH", "Observed item lines and subtotal differ.");
  }
  const {itemSubtotalPaise, deliveryFeePaise, otherFeesPaise, discountPaise, totalPayablePaise} = charges;
  if (itemSubtotalPaise !== null && deliveryFeePaise !== null && otherFeesPaise !== null && discountPaise !== null && totalPayablePaise !== null
    && itemSubtotalPaise + deliveryFeePaise + otherFeesPaise - discountPaise !== totalPayablePaise) {
    add("observedCharges.totalPayablePaise", "TOTAL_MISMATCH", "Displayed total does not reconcile. Verify the fee or discount breakdown.");
  }
  return issues;
}
