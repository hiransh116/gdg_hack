export type CartItem = {
  name: string;
  packSize: string | null;
  quantity: number | null;
  unitPricePaise: number | null;
  lineTotalPaise: number | null;
  ambiguity: string | null;
};

export type ObservedCharges = {
  itemSubtotalPaise: number | null;
  deliveryFeePaise: number | null;
  otherFeesPaise: number | null;
  discountPaise: number | null;
  totalPayablePaise: number | null;
};

export type CartObservation = {
  merchantLabel: string | null;
  currency: string | null;
  items: CartItem[];
  observedCharges: ObservedCharges;
};

export type DocumentKind = "cart" | "shopping_list" | "catalog" | "checkout" | "invoice";
export type Source =
  | { kind: "text"; text: string }
  | { kind: "image"; bytes: Uint8Array; mimeType: "image/png" | "image/jpeg" };

export type ExtractionInput = {
  documentKind: DocumentKind;
  source: Source;
  capturedAt?: string;
};

export type Issue = { field: string; code: string; message: string };

export type Draft = {
  status: "REVIEW_REQUIRED";
  source: "fixture" | "gemini";
  documentKind: DocumentKind;
  capturedAt: string | null;
  receivedAt: string;
  model: string | null;
  promptVersion: string;
  observation: CartObservation;
  issues: Issue[];
  confirmed: false;
};

export type ManualRequired = {
  status: "MANUAL_REQUIRED";
  code: "INVALID_INPUT" | "PROVIDER_UNAVAILABLE" | "INVALID_MODEL_OUTPUT";
  message: string;
  confirmed: false;
};

export type ExtractionResult = Draft | ManualRequired;
