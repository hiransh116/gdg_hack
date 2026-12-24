import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { extractCart, geminiRunner } from "./extract.ts";
import { extractImageBatch } from "./batch.ts";
import type { DocumentKind, Source } from "./types.ts";

const args = process.argv.slice(2);
const arg = (name: string) => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const fixtureMode = args.includes("--fixture");
const debug = args.includes("--debug");
const textPath = arg("--text");
const imagePath = arg("--image");
const imagePaths = args.flatMap((value, i) => value === "--image" && args[i+1] && !args[i+1].startsWith("--") ? [args[i+1]] : []);
const providedKind = arg("--kind") ?? "cart";
const model = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";

if (!fixtureMode && (!textPath === !imagePath)) {
  console.error("Usage: npm run extract -- --text path.txt | --image path.png [--kind cart|shopping_list|catalog|checkout|invoice] [--captured-at ISO] or npm run demo");
  process.exitCode = 2;
} else if (!fixtureMode && imagePaths.length > 1) {
  if (imagePaths.length > 6) {
    console.error("Use at most 6 images per batch.");
    process.exitCode = 2;
  } else {
    try {
      const images = imagePaths.map(path => ({bytes: readFileSync(path), mimeType: extname(path).toLowerCase() === ".png" ? "image/png" as const : "image/jpeg" as const}));
      const result = await extractImageBatch(images, providedKind as DocumentKind, geminiRunner(process.env.GEMINI_API_KEY, model), {source: "gemini", model}, arg("--captured-at"), debug ? message => console.error(`[Gemini diagnostic] ${message}`) : undefined, args.includes("--confirm-overlap"));
      console.log(JSON.stringify(result, null, 2));
      if (result.incomplete || result.status === "MANUAL_REQUIRED") process.exitCode = 1;
    } catch {
      console.error("Could not read or process batch. Check image paths and input limits.");
      process.exitCode = 2;
    }
  }
} else {
  const source: Source = fixtureMode
    ? {kind: "text", text: readFileSync(new URL("../fixtures/sample-cart.txt", import.meta.url), "utf8")}
    : textPath
      ? {kind: "text", text: readFileSync(textPath, "utf8")}
      : {kind: "image", bytes: readFileSync(imagePath!), mimeType: extname(imagePath!).toLowerCase() === ".png" ? "image/png" : "image/jpeg"};
  const run = fixtureMode
    ? async () => readFileSync(new URL("../fixtures/sample-cart.expected.json", import.meta.url), "utf8")
    : geminiRunner(process.env.GEMINI_API_KEY, model);
  const result = await extractCart({documentKind: providedKind as DocumentKind, source, capturedAt: arg("--captured-at")}, run, {source: fixtureMode ? "fixture" : "gemini", model: fixtureMode ? null : model}, debug ? message => console.error(`[Gemini diagnostic] ${message}`) : undefined);
  console.log(JSON.stringify(result, null, 2));
  if (result.status === "MANUAL_REQUIRED") process.exitCode = 1;
}
