import { defineCapability } from "./core.js";

type Result = { status: number; statusText?: string; responseHeaders?: string; response?: ArrayBuffer; finalUrl?: string };
type Handle = { abort?: () => void };
type Details = {
  url: string; method: string; headers: Record<string, string>; data?: string;
  responseType: "arraybuffer"; anonymous: boolean; redirect: "error"; timeout: number;
  onload(result: Result): void; onerror(): void; ontimeout(): void; onabort(): void;
};
type Transport = (details: Details) => Handle | (Promise<Result> & Handle) | void;
declare const GM: { xmlHttpRequest?: Transport } | undefined;
declare const GM_xmlhttpRequest: Transport | undefined;

export interface GMHttpOptions { connect: readonly string[]; credentialedSameOrigin?: boolean; optional?: boolean }
export interface GMRequestOptions {
  method?: string; headers?: HeadersInit; body?: string; signal?: AbortSignal; timeoutMs?: number; credentials?: RequestCredentials;
}
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function gmHttp(options: GMHttpOptions) {
  if (!Array.isArray(options?.connect) || !options.connect.length || options.connect.some(host => typeof host !== "string" || !HOST.test(host))) {
    throw new TypeError("BROTO: GM HTTP requires exact lowercase hostnames");
  }
  if (options.credentialedSameOrigin !== undefined && typeof options.credentialedSameOrigin !== "boolean" ||
      options.optional !== undefined && typeof options.optional !== "boolean") throw new TypeError("BROTO: Invalid GM HTTP options");
  const allowed = new Set(options.connect);
  const credentialed = options.credentialedSameOrigin === true;
  function checked(input: string | URL) {
    const url = new URL(input, location.href);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !allowed.has(url.hostname)) {
      throw new TypeError("BROTO: GM HTTP destination not declared in connect");
    }
    return url;
  }
  return defineCapability({
    id: "gm-http",
    create(_context, signal) {
      const modern = typeof GM !== "undefined" ? GM : undefined;
      const send = modern?.xmlHttpRequest?.bind(modern) ?? (typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest : undefined);
      if (!send && !options.optional) throw new Error("BROTO: GM HTTP unavailable; check manager and grants");
      async function request(input: string | URL, init: GMRequestOptions = {}): Promise<Response> {
        if (!send) throw new Error("BROTO: GM HTTP unavailable; check manager and grants");
        const url = checked(input);
        const credentials = init.credentials === "include" || init.credentials === "same-origin";
        if (init.credentials === "include" && (!credentialed || url.origin !== location.origin)) throw new TypeError("BROTO: Credentialed GM HTTP requires opt-in and same origin");
        const method = (init.method ?? "GET").toUpperCase();
        if (!/^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/.test(method)) throw new TypeError("BROTO: Unsupported HTTP method");
        if (init.body !== undefined && (typeof init.body !== "string" || /^(GET|HEAD)$/.test(method))) throw new TypeError("BROTO: Invalid HTTP body");
        const timeout = init.timeoutMs ?? 30000;
        if (!Number.isInteger(timeout) || timeout < 1 || timeout > 120000) throw new TypeError("BROTO: Invalid HTTP timeout");
        return new Promise<Response>((resolve, reject) => {
          const caller = init.signal;
          let finished = false;
          let handle: Handle | undefined;
          let abortPending = false;
          const error = (name: string, message: string) => new DOMException(message, name);
          function finish(value: Response | unknown, success = false) {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            signal.removeEventListener("abort", stop);
            caller?.removeEventListener("abort", stop);
            if (success) resolve(value as Response);
            else reject(value);
          }
          function cancel(name: string, message: string) {
            if (finished) return;
            abortPending = true;
            finish(error(name, message));
            try { handle?.abort?.(); } catch { /* Settlement already recorded. */ }
          }
          function stop() { cancel("AbortError", "Aborted"); }
          const timer = setTimeout(() => cancel("TimeoutError", "Request timed out"), timeout);
          function loaded(result: Result) {
            if (finished) return;
            try {
              // A manager may ignore redirect:error. Reject a changed final URL if reported.
              if (result.finalUrl && checked(result.finalUrl).href !== url.href) throw new TypeError("BROTO: Redirect not allowed");
              const headers = new Headers();
              for (const line of (result.responseHeaders ?? "").split(/\r?\n/)) {
                const index = line.indexOf(":");
                if (index > 0) headers.append(line.slice(0, index).trim(), line.slice(index + 1).trim());
              }
              const body = method === "HEAD" || [204, 205, 304].includes(result.status) ? null : result.response ?? null;
              finish(new Response(body, { status: result.status, statusText: result.statusText, headers }), true);
            } catch (cause) { finish(cause); }
          }
          if (signal.aborted || caller?.aborted) { stop(); return; }
          signal.addEventListener("abort", stop, { once: true });
          caller?.addEventListener("abort", stop, { once: true });
          try {
            const result = send({
              url: url.href, method, headers: Object.fromEntries(new Headers(init.headers)), data: init.body,
              responseType: "arraybuffer", anonymous: !(credentialed && credentials && url.origin === location.origin), redirect: "error", timeout,
              onload: loaded, onerror: () => finish(new TypeError("GM request failed")),
              ontimeout: () => cancel("TimeoutError", "Request timed out"), onabort: stop,
            });
            handle = result || undefined;
            if (abortPending) handle?.abort?.();
            if (result && "then" in result && typeof result.then === "function") void result.then(loaded, cause => finish(cause));
          } catch (cause) { finish(cause); }
        });
      }
      return { api: Object.freeze({ request, available: !!send }) };
    },
  });
}
