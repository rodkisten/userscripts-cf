import { createDomEngine } from "@/runtime/dom-engine.js";

export function createDomFeature(host: Window & typeof globalThis, signal: AbortSignal, owner = "unknown") {
  return createDomEngine({ root: host.document, signal, host, owner });
}
