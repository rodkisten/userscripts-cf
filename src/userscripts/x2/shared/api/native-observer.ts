import { observePageFetch, observePageXHR } from "@/runtime/network-interceptors.js";
import { createOperationRegistry } from "./operation-registry.js";
import { describeOperation } from "./observed-operation.js";

declare const unsafeWindow: (Window & typeof globalThis) | undefined;

/** Do not silently observe the sandbox when the page realm is unavailable. */
export function startNativeOperationObserver(signal: AbortSignal) {
  const registry = createOperationRegistry(location.origin);
  const host = typeof unsafeWindow === "undefined" ? undefined : unsafeWindow;
  if (!host || signal.aborted) return { registry, available: false };
  const matchUrl = (url: string) => describeOperation({ url, method: "GET", durationMs: 0 }, location.origin) !== null;
  const record = (event: Parameters<typeof registry.record>[0]) => {
    registry.record(event);
    const operation = describeOperation(event, location.origin);
    if (operation) document.dispatchEvent(new CustomEvent("rod:graphql-operation", { detail: JSON.stringify(operation) }));
  };
  const options = { host, signal, matchUrl, maxBodyCharacters: 0 };
  let stopFetch: (() => void) | undefined;
  try {
    stopFetch = observePageFetch(record, options);
    const stopXHR = observePageXHR(record, options);
    signal.addEventListener("abort", () => { stopFetch?.(); stopXHR(); registry.clear(); }, { once: true });
    return { registry, available: true };
  } catch {
    stopFetch?.();
    registry.clear();
    return { registry, available: false };
  }
}
