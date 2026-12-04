import type { X2Http } from "./shared/api/types.js";
import type { gmHttp } from "@/runtime/broto/capabilities/gm-http.js";
import type { http } from "@/runtime/broto/capabilities/http.js";
import type { CapabilityContext } from "@/runtime/broto/capabilities/core.js";

type Transport = CapabilityContext<{ gm: ReturnType<typeof gmHttp>; native: ReturnType<typeof http> }>;

/** GM first. Never replay a mutation following an uncertain GM outcome. */
export function createX2CapabilityTransport({ gm, native }: Transport): X2Http {
  return {
    async request(input, options = {}) {
      const request = input instanceof Request ? new Request(input, options) : undefined;
      const url = new URL(request?.url ?? String(input), location.href);
      const method = (request?.method ?? options.method ?? "GET").toUpperCase();
      const body = request && !/^(GET|HEAD)$/.test(method) ? await request.text() : options.body;
      if (body != null && typeof body !== "string") {
        throw new TypeError("X2 capability transport requires a string body");
      }
      const init = {
        method, headers: request?.headers ?? options.headers, body: typeof body === "string" ? body : undefined,
        signal: request?.signal ?? options.signal ?? undefined, credentials: request?.credentials ?? options.credentials,
        timeoutMs: options.timeoutMs,
      };
      const nativeRequest = async () => {
        const controller = new AbortController();
        const abort = () => controller.abort();
        if (init.signal?.aborted) {
          abort();
        }
        init.signal?.addEventListener("abort", abort, { once: true });
        const timer = init.timeoutMs ? setTimeout(abort, init.timeoutMs) : undefined;
        try { return await native.request(url, { ...init, signal: controller.signal }); }
        finally {
          clearTimeout(timer);
          init.signal?.removeEventListener("abort", abort);
        }
      };
      if (options.transport === "fetch") {
        return nativeRequest();
      }
      if (!gm.available && options.transport !== "gm") {
        return nativeRequest();
      }
      try {
        return await gm.request(url, init);
      } catch (error) {
        if (options.transport === "gm" || !/^(GET|HEAD)$/.test(method) || url.origin !== location.origin || init.signal?.aborted ||
            (error instanceof DOMException && error.name === "AbortError") ||
            !(error instanceof TypeError && error.message === "GM request failed")) {
          throw error;
        }
        return nativeRequest();
      }
    },
  };
}
