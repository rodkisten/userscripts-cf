import { defineCapability } from "./core.js";

// Native same-origin transport. Cross-origin GM requests are intentionally separate.
export function http() {
  return defineCapability({
    id: "http",
    create(_context, signal) {
      async function request(input: string | URL, init: RequestInit = {}): Promise<Response> {
        const url = new URL(input, location.href);
        if (!["http:", "https:"].includes(url.protocol) || url.origin !== location.origin || url.username || url.password) {
          throw new TypeError("BROTO: HTTP requires a same-origin HTTP(S) URL");
        }
        const controller = new AbortController();
        const caller = init.signal;
        const abort = () => controller.abort();
        if (signal.aborted || caller?.aborted) abort();
        if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
        signal.addEventListener("abort", abort, { once: true });
        caller?.addEventListener("abort", abort, { once: true });
        try {
          return await fetch(url.href, { ...init, mode: "same-origin", redirect: "error", signal: controller.signal });
        } finally {
          signal.removeEventListener("abort", abort);
          caller?.removeEventListener("abort", abort);
        }
      }
      return { api: Object.freeze({ request }) };
    },
  });
}
