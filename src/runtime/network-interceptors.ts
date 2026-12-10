import type { HttpRequestOptions } from "./http-client.js";

// ============================================================================
// 1. PROGRAMMATIC HTTP CLIENT INTERCEPTORS
// ============================================================================

export interface InterceptorOptions {
  priority?: number;
  once?: boolean;
  match?: string | RegExp | ((value: any) => boolean);
  signal?: AbortSignal;
}

export type InterceptorCallback<T = any> = (value: T) => any | Promise<any>;

export interface NetworkInterceptors {
  interceptRequest: (callback: InterceptorCallback, options?: InterceptorOptions) => () => void;
  interceptResponse: (callback: InterceptorCallback, options?: InterceptorOptions) => () => void;
  request: (url: RequestInfo | URL, options?: HttpRequestOptions) => Promise<Response>;
  dispose: () => void;
}

export interface NetworkInterceptorsConfig {
  signal?: AbortSignal;
  onError?: (...args: any[]) => void;
}

interface RegistryItem {
  callback: InterceptorCallback;
  priority: number;
  once: boolean;
  match?: InterceptorOptions["match"];
}

interface NetworkRegistry {
  requests: Set<RegistryItem>;
  responses: Set<RegistryItem>;
  original: (input: RequestInfo | URL, init?: HttpRequestOptions) => Promise<Response>;
}

const registries = new WeakMap<any, NetworkRegistry>();

export function createNetworkInterceptors(
  http: { request: (input: RequestInfo | URL, init?: HttpRequestOptions) => Promise<Response> },
  { signal, onError = console.error }: NetworkInterceptorsConfig = {},
): NetworkInterceptors {
  let registry = registries.get(http);
  if (!registry) {
    registry = { requests: new Set(), responses: new Set(), original: http.request.bind(http) };
    registries.set(http, registry);
  }

  const owned = new Set<() => void>();

  function register(
    kind: "requests" | "responses",
    callback: InterceptorCallback,
    options: InterceptorOptions = {},
  ): () => void {
    if (typeof callback !== "function") throw new TypeError("Interceptor must be a function");
    const item: RegistryItem = {
      callback,
      priority: options.priority ?? 0,
      once: !!options.once,
      match: options.match,
    };

    const entries = registry![kind];
    entries.add(item);

    const off = () => {
      entries.delete(item);
      owned.delete(off);
      options.signal?.removeEventListener("abort", off);
    };

    owned.add(off);
    if (options.signal?.aborted || signal?.aborted) off();
    else options.signal?.addEventListener("abort", off, { once: true });

    return off;
  }

  async function apply(kind: "requests" | "responses", value: any): Promise<any> {
    let current = value;
    for (const item of [...registry![kind]].sort((a, b) => b.priority - a.priority)) {
      if (!registry![kind].has(item)) continue;

      if (item.match) {
        const targetUrl = String(current?.url ?? "");
        const matches =
          typeof item.match === "function"
            ? item.match(current)
            : item.match instanceof RegExp
              ? item.match.test(targetUrl)
              : targetUrl.includes(String(item.match));
        if (!matches) continue;
      }

      if (item.once) registry![kind].delete(item);

      try {
        const next = await item.callback(current);
        if (next !== undefined) current = next;
      } catch (error) {
        onError("[Userscripts CF interceptor]", error);
      }
    }
    return current;
  }

  const request = async (url: RequestInfo | URL, options: HttpRequestOptions = {}): Promise<Response> => {
    const initial = { url: String(url), ...options };
    const modified = await apply("requests", initial);
    const response = await registry!.original(modified.url, modified);
    const result = await apply("responses", response);
    return result instanceof Response ? result : response;
  };

  const dispose = () => {
    for (const off of [...owned]) off();
    signal?.removeEventListener("abort", dispose);
  };

  if (signal?.aborted) dispose();
  else signal?.addEventListener("abort", dispose, { once: true });

  return Object.freeze({
    interceptRequest: (callback, options) => register("requests", callback, options),
    interceptResponse: (callback, options) => register("responses", callback, options),
    request,
    dispose,
  });
}

// ============================================================================
// 2. FULL PAYLOAD SERIALIZATION & STREAM READING HELPERS (NO TRUNCATION/REDACTION)
// ============================================================================

const TEXT_CONTENT_RE =
  /json|text|xml|javascript|graphql|html|x-www-form-urlencoded|yaml|csv|svg|event-stream/i;

function serializeHeaders(headers?: HeadersInit | Headers | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!headers) return result;
  try {
    const normalized = headers instanceof Headers ? headers : new Headers(headers);
    normalized.forEach((value, name) => {
      result[name] = value;
    });
  } catch {
    if (typeof headers === "object" && !Array.isArray(headers)) {
      for (const [k, v] of Object.entries(headers)) {
        if (v !== undefined) result[k.toLowerCase()] = String(v);
      }
    }
  }
  return result;
}

function bufferToTextOrDataUrl(buffer: ArrayBufferLike, contentType?: string | null): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength === 0) return "";

  if (!contentType || TEXT_CONTENT_RE.test(contentType)) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      // Fallback para Base64 se contiver bytes inválidos em UTF-8
    }
  }

  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${contentType || "application/octet-stream"};base64,${btoa(binary)}`;
}

async function readFullStream(
  stream: ReadableStream<Uint8Array> | null | undefined,
  contentType?: string | null,
  limit = Infinity,
): Promise<{ text: string; truncated: boolean }> {
  if (!stream || limit <= 0) return { text: "", truncated: false };

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      if (totalBytes + value.byteLength > limit) {
        const remaining = Math.max(0, limit - totalBytes);
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          totalBytes += remaining;
        }
        truncated = true;
        void reader.cancel().catch(() => {});
        break;
      }

      chunks.push(value);
      totalBytes += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return {
    text: bufferToTextOrDataUrl(merged.buffer, contentType),
    truncated,
  };
}

async function serializeAnyBody(
  rawBody: unknown,
  contentType: string | null,
  limit = Infinity,
): Promise<{ body: string | null; truncated: boolean; passthroughBody?: BodyInit }> {
  if (limit <= 0 || rawBody === undefined || rawBody === null) {
    return { body: null, truncated: false };
  }

  if (typeof rawBody === "string") {
    return {
      body: limit === Infinity ? rawBody : rawBody.slice(0, limit),
      truncated: rawBody.length > limit,
    };
  }

  if (typeof URLSearchParams !== "undefined" && rawBody instanceof URLSearchParams) {
    const serialized = rawBody.toString();
    return {
      body: limit === Infinity ? serialized : serialized.slice(0, limit),
      truncated: serialized.length > limit,
    };
  }

  if (typeof FormData !== "undefined" && rawBody instanceof FormData) {
    const parts: string[] = [];
    for (const [key, value] of rawBody.entries()) {
      if (typeof value === "string") {
        parts.push(`${key}=${value}`);
      } else {
        const buf = await value.slice(0, limit).arrayBuffer();
        const encoded = bufferToTextOrDataUrl(buf, value.type);
        parts.push(
          `${key}=[File name="${value.name}" type="${value.type}" size=${value.size} content="${encoded}"]`,
        );
      }
    }
    const serialized = parts.join("&");
    return {
      body: limit === Infinity ? serialized : serialized.slice(0, limit),
      truncated: serialized.length > limit,
    };
  }

  if (typeof Blob !== "undefined" && rawBody instanceof Blob) {
    const buf = await rawBody.slice(0, limit).arrayBuffer();
    const encoded = bufferToTextOrDataUrl(buf, rawBody.type || contentType);
    return {
      body: limit === Infinity ? encoded : encoded.slice(0, limit),
      truncated: encoded.length > limit,
    };
  }

  if (rawBody instanceof ArrayBuffer) {
    const encoded = bufferToTextOrDataUrl(rawBody.slice(0, limit), contentType);
    return {
      body: limit === Infinity ? encoded : encoded.slice(0, limit),
      truncated: encoded.length > limit,
    };
  }

  if (ArrayBuffer.isView(rawBody)) {
    const slice = rawBody.buffer.slice(rawBody.byteOffset, rawBody.byteOffset + Math.min(rawBody.byteLength, limit));
    const encoded = bufferToTextOrDataUrl(slice, contentType);
    return {
      body: limit === Infinity ? encoded : encoded.slice(0, limit),
      truncated: encoded.length > limit,
    };
  }

  if (typeof ReadableStream !== "undefined" && rawBody instanceof ReadableStream) {
    return { body: null, truncated: true };
  }

  try {
    const fallback = typeof rawBody === "object" ? JSON.stringify(rawBody) : String(rawBody);
    return {
      body: limit === Infinity ? fallback : fallback.slice(0, limit),
      truncated: fallback.length > limit,
    };
  } catch {
    return { body: String(rawBody), truncated: false };
  }
}

// ============================================================================
// 3. UNIFIED NETWORK EVENT TYPES
// ============================================================================

export type NetworkTransport = "fetch" | "xhr" | "beacon" | "websocket" | "eventsource";

export interface NetworkObserverEvent {
  transport: NetworkTransport;
  url: string;
  method: string;
  status?: number;
  durationMs: number;
  responseUrl?: string;
  requestBody?: string | null;
  body?: string | null;
  requestContentType?: string | null;
  responseContentType?: string | null;
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;
  requestTruncated?: boolean;
  truncated?: boolean;
  direction?: "outbound" | "inbound" | "open" | "close" | "error";
  error?: string;
}

function matchesObserverUrl(match: ((url: string) => boolean) | undefined, url: string): boolean {
  try { return !match || match(url); } catch { return false; }
}

export interface ObserverOptions {
  host?: Window & typeof globalThis;
  signal?: AbortSignal;
  maxBodyCharacters?: number;
  matchUrl?: (url: string) => boolean;
}

// Retrocompatibilidade com nomes anteriores
export type FetchObserverEvent = NetworkObserverEvent;
export type FetchObserverOptions = ObserverOptions;
export type XHRObserverEvent = NetworkObserverEvent;
export type XHRObserverOptions = ObserverOptions;

// ============================================================================
// 4. FETCH OBSERVER (CAPTURA INTEGRAL DE REQUEST E RESPONSE)
// ============================================================================

interface FetchListenerEntry {
  callback: (event: FetchObserverEvent) => void;
  maxBodyCharacters: number;
  matchUrl?: (url: string) => boolean;
}

interface FetchRegistryEntry {
  original: typeof window.fetch;
  wrapped: typeof window.fetch;
  listeners: Set<FetchListenerEntry>;
}

// Share compatible observer registries across independently evaluated bundles in this realm.
function sharedObserverRegistry<K extends object, V>(name: string): WeakMap<K, V> {
  const key = Symbol.for("rodkisten.userscripts.network.v1." + name);
  const realm = globalThis as typeof globalThis & { [key: symbol]: unknown };
  try {
    const existing = realm[key];
    if (existing instanceof WeakMap) return existing as WeakMap<K, V>;
    const registry = new WeakMap<K, V>();
    Object.defineProperty(realm, key, { value: registry, configurable: true });
    return registry;
  } catch {
    return new WeakMap<K, V>();
  }
}

const nativeFetchObservers = sharedObserverRegistry<Window & typeof globalThis, FetchRegistryEntry>("fetch");

export function observePageFetch(
  callback: (event: FetchObserverEvent) => void,
  { host = window, signal, maxBodyCharacters = Infinity, matchUrl }: FetchObserverOptions = {},
): () => void {
  if (typeof callback !== "function") throw new TypeError("Expected network observer");
  if (typeof host.fetch !== "function") return () => {};

  let entry = nativeFetchObservers.get(host);
  if (!entry) {
    const original = host.fetch;
    const listeners = new Set<FetchListenerEntry>();

    const getEffectiveLimit = (url: string) => {
      let limit = 0;
      for (const item of listeners) {
        if (matchesObserverUrl(item.matchUrl, url) && item.maxBodyCharacters > limit) limit = item.maxBodyCharacters;
      }
      return limit;
    };

    const emit = (event: FetchObserverEvent) => {
      for (const listener of [...listeners]) {
        try {
          if (!matchesObserverUrl(listener.matchUrl, event.url)) continue;
          if (listener.maxBodyCharacters <= 0) {
            listener.callback({
              ...event,
              body: null,
              requestBody: undefined,
              truncated: false,
              requestTruncated: false,
            });
          } else if (listener.maxBodyCharacters === Infinity) {
            listener.callback(event);
          } else {
            listener.callback({
              ...event,
              body: event.body ? event.body.slice(0, listener.maxBodyCharacters) : event.body,
              requestBody: event.requestBody
                ? event.requestBody.slice(0, listener.maxBodyCharacters)
                : event.requestBody,
              truncated: event.truncated || (event.body?.length ?? 0) > listener.maxBodyCharacters,
              requestTruncated:
                event.requestTruncated || (event.requestBody?.length ?? 0) > listener.maxBodyCharacters,
            });
          }
        } catch {
          /* Nunca interrompe a execução da página */
        }
      }
    };

    const wrapped: typeof window.fetch = function (this: any, ...args: Parameters<typeof window.fetch>) {
      const responsePromise = original.apply(this, args);
      try {
        const start = performance.now();
        const input = args[0];
        const init = args[1];

  
        const isRequestObj = typeof Request !== "undefined" && input instanceof Request;
        const url = typeof input === "string" ? input : isRequestObj ? input.url : String(input);
        const effectiveLimit = getEffectiveLimit(url);
        const method = (init?.method || (isRequestObj ? input.method : "GET")).toUpperCase();
  
        const mergedHeaders = new Headers(isRequestObj ? input.headers : undefined);
        if (init?.headers) {
          new Headers(init.headers).forEach((v, k) => mergedHeaders.set(k, v));
        }
        const requestContentType = mergedHeaders.get("content-type");
        const requestHeaders = serializeHeaders(mergedHeaders);
  
        // Never clone or tee an upload stream: observation must not change backpressure.
        const rawBody = init?.body;
        const streamingBody =
          (typeof ReadableStream !== "undefined" && rawBody instanceof ReadableStream) ||
          (isRequestObj && rawBody === undefined && !!input.body);
        const requestBodyPromise =
          effectiveLimit > 0 && !streamingBody
            ? serializeAnyBody(rawBody, requestContentType, effectiveLimit)
            : Promise.resolve({ body: null, truncated: effectiveLimit > 0 && streamingBody });
  
        void requestBodyPromise.catch(() => {});
  
        void Promise.resolve(responsePromise).then(
          async (response) => {
            const responseContentType = response.headers?.get("content-type") || null;
            const responseHeaders = serializeHeaders(response.headers);
            const currentLimit = getEffectiveLimit(url);
  
            let body: string | null = null;
            let truncated = false;
  
            try {
              if (currentLimit > 0 && response.body) {
                const clonedResponse = response.clone();
                const readResult = await readFullStream(clonedResponse.body, responseContentType, currentLimit);
                body = readResult.text;
                truncated = readResult.truncated;
              }
            } catch {
              /* Respostas opacas (no-cors) não expõem body no JS */
            }
  
            const reqData = await requestBodyPromise.catch(() => ({ body: null, truncated: true }));
            emit({
              transport: "fetch",
              url,
              method,
              status: response.status,
              durationMs: Math.round(performance.now() - start),
              responseUrl: response.url,
              requestBody: reqData.body,
              requestTruncated: reqData.truncated,
              requestContentType,
              requestHeaders,
              responseContentType,
              responseHeaders,
              body,
              truncated,
            });
          },
          async (error) => {
            const reqData = await requestBodyPromise.catch(() => ({ body: null, truncated: true }));
            emit({
              transport: "fetch",
              url,
              method,
              durationMs: Math.round(performance.now() - start),
              requestBody: reqData.body,
              requestTruncated: reqData.truncated,
              requestContentType,
              requestHeaders,
              error: String(error),
            });
          },
        ).catch(() => {});
      } catch {
        // Observer failures must never replace the native fetch result.
      }

      return responsePromise;
    };

    host.fetch = wrapped;
    entry = { original, wrapped, listeners };
    nativeFetchObservers.set(host, entry);
  }

  const listenerEntry: FetchListenerEntry = { callback, maxBodyCharacters, matchUrl };
  entry.listeners.add(listenerEntry);

  const off = () => {
    entry!.listeners.delete(listenerEntry);
    if (!entry!.listeners.size) {
      if (host.fetch === entry!.wrapped) host.fetch = entry!.original;
      nativeFetchObservers.delete(host);
    }
    signal?.removeEventListener("abort", off);
  };

  if (signal?.aborted) off();
  else signal?.addEventListener("abort", off, { once: true });

  return off;
}

// ============================================================================
// 5. XHR OBSERVER (TODOS OS RESPONSE TYPES E REQUEST BODIES)
// ============================================================================

interface XHRListenerEntry {
  callback: (event: XHRObserverEvent) => void;
  maxBodyCharacters: number;
  matchUrl?: (url: string) => boolean;
}

interface XHRRegistryEntry {
  open: typeof XMLHttpRequest.prototype.open;
  send: typeof XMLHttpRequest.prototype.send;
  setRequestHeader: typeof XMLHttpRequest.prototype.setRequestHeader;
  patchedOpen: typeof XMLHttpRequest.prototype.open;
  patchedSend: typeof XMLHttpRequest.prototype.send;
  patchedSetRequestHeader: typeof XMLHttpRequest.prototype.setRequestHeader;
  listeners: Set<XHRListenerEntry>;
}

const xhrObservers = sharedObserverRegistry<object, XHRRegistryEntry>("xhr");

export function observePageXHR(
  callback: (event: XHRObserverEvent) => void,
  { host = window, signal, maxBodyCharacters = Infinity, matchUrl }: XHRObserverOptions = {},
): () => void {
  const prototype = host.XMLHttpRequest?.prototype;
  if (!prototype) return () => {};

  let entry = xhrObservers.get(prototype);
  if (!entry) {
    const open = prototype.open;
    const send = prototype.send;
    const setRequestHeader = prototype.setRequestHeader;
    const listeners = new Set<XHRListenerEntry>();
    const metadata = new WeakMap<
      XMLHttpRequest,
      { method: string; url: string; requestHeaders: Record<string, string> }
    >();

    const getEffectiveLimit = (url: string) => {
      let limit = 0;
      for (const item of listeners) {
        if (matchesObserverUrl(item.matchUrl, url) && item.maxBodyCharacters > limit) limit = item.maxBodyCharacters;
      }
      return limit;
    };

    const patchedOpen = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: any[]) {
      const result = open.call(this, method, url, ...(rest as [any, any]));
      try {
        metadata.set(this, { method: String(method).toUpperCase(), url: String(url), requestHeaders: {} });
      } catch {
        metadata.delete(this);
      }
      return result;
    };

    const patchedSetRequestHeader = function (this: XMLHttpRequest, name: string, value: string) {
      const result = setRequestHeader.call(this, name, value);
      try {
        const info = metadata.get(this);
        if (info) {
        const key = name.toLowerCase();
        info.requestHeaders[key] = info.requestHeaders[key]
          ? `${info.requestHeaders[key]}, ${value}`
          : String(value);
        }
      } catch {}
      return result;
    };

    const patchedSend = function (this: XMLHttpRequest, ...args: any[]) {
      let onLoadEnd: (() => void) | undefined;
      try {
        const info = metadata.get(this) || { method: "GET", url: "", requestHeaders: {} };
        const start = performance.now();
        const bodyLimit = getEffectiveLimit(info.url);
        const requestContentType = info.requestHeaders["content-type"] || null;
  
        const requestBodyPromise =
          bodyLimit > 0 && args[0] !== undefined && args[0] !== null
            ? serializeAnyBody(args[0], requestContentType, bodyLimit)
            : Promise.resolve({ body: null, truncated: false });
  
        void requestBodyPromise.catch(() => {});
        const capture = async () => {
            const reqData = await requestBodyPromise.catch(() => ({ body: null, truncated: true }));
            const responseContentType = this.getResponseHeader("content-type") || null;
            const responseHeaders: Record<string, string> = {};
  
            try {
              const rawHeaders = this.getAllResponseHeaders();
              for (const line of rawHeaders.split(/\r?\n/)) {
                const colon = line.indexOf(":");
                if (colon <= 0) continue;
                const name = line.slice(0, colon).trim().toLowerCase();
                const value = line.slice(colon + 1).trim();
                responseHeaders[name] = responseHeaders[name] ? `${responseHeaders[name]}, ${value}` : value;
              }
            } catch {}
  
            const limit = getEffectiveLimit(info.url);
            let body: string | null = null;
            let truncated = false;
  
            try {
              if (limit > 0) {
                if (this.responseType === "" || this.responseType === "text") {
                  const raw = String(this.responseText ?? "");
                  body = limit === Infinity ? raw : raw.slice(0, limit);
                  truncated = raw.length > limit;
                } else if (this.responseType === "json" && this.response !== null) {
                  const serialized = JSON.stringify(this.response);
                  body = limit === Infinity ? serialized : serialized.slice(0, limit);
                  truncated = serialized.length > limit;
                } else if (this.responseType === "arraybuffer" && this.response instanceof ArrayBuffer) {
                  const encoded = bufferToTextOrDataUrl(this.response.slice(0, limit), responseContentType);
                  body = limit === Infinity ? encoded : encoded.slice(0, limit);
                  truncated = encoded.length > limit;
                } else if (this.responseType === "blob" && this.response instanceof Blob) {
                  const buf = await this.response.slice(0, limit).arrayBuffer();
                  const encoded = bufferToTextOrDataUrl(buf, this.response.type || responseContentType);
                  body = limit === Infinity ? encoded : encoded.slice(0, limit);
                  truncated = encoded.length > limit;
                } else if (this.responseType === "document" && this.response) {
                  const serialized = new XMLSerializer().serializeToString(this.response);
                  body = limit === Infinity ? serialized : serialized.slice(0, limit);
                  truncated = serialized.length > limit;
                }
              }
            } catch {}
  
            const event: XHRObserverEvent = {
              transport: "xhr",
              url: info.url,
              responseUrl: this.responseURL || info.url,
              method: info.method,
              requestBody: reqData.body,
              requestTruncated: reqData.truncated,
              requestContentType,
              requestHeaders: info.requestHeaders,
              responseHeaders,
              status: this.status,
              durationMs: Math.round(performance.now() - start),
              responseContentType,
              body,
              truncated,
              ...(this.status === 0 ? { error: "Network error or aborted XHR" } : {}),
            };
  
            for (const listener of [...listeners]) {
              try {
                if (!matchesObserverUrl(listener.matchUrl, event.url)) continue;
          if (listener.maxBodyCharacters <= 0) {
                  listener.callback({
                    ...event,
                    body: null,
                    requestBody: undefined,
                    truncated: false,
                    requestTruncated: false,
                  });
                } else if (listener.maxBodyCharacters === Infinity) {
                  listener.callback(event);
                } else {
                  listener.callback({
                    ...event,
                    body: event.body ? event.body.slice(0, listener.maxBodyCharacters) : event.body,
                    requestBody: event.requestBody?.slice(0, listener.maxBodyCharacters),
                    requestTruncated:
                      event.requestTruncated || (event.requestBody?.length ?? 0) > listener.maxBodyCharacters,
                    truncated: event.truncated || (event.body?.length ?? 0) > listener.maxBodyCharacters,
                  });
                }
              } catch {}
            }
        };
        onLoadEnd = () => { void capture().catch(() => {}); };
        this.addEventListener("loadend", onLoadEnd, { once: true });
      } catch {}
      try {
        return send.apply(this, args);
      } catch (error) {
        if (onLoadEnd) {
          try { this.removeEventListener("loadend", onLoadEnd); } catch {}
        }
        throw error;
      }
    };

    prototype.open = patchedOpen;
    prototype.send = patchedSend;
    prototype.setRequestHeader = patchedSetRequestHeader;
    entry = { open, send, setRequestHeader, patchedOpen, patchedSend, patchedSetRequestHeader, listeners };
    xhrObservers.set(prototype, entry);
  }

  const listenerEntry: XHRListenerEntry = { callback, maxBodyCharacters, matchUrl };
  entry.listeners.add(listenerEntry);

  const off = () => {
    entry!.listeners.delete(listenerEntry);
    if (!entry!.listeners.size) {
      if (prototype.open === entry!.patchedOpen) prototype.open = entry!.open;
      if (prototype.send === entry!.patchedSend) prototype.send = entry!.send;
      if (prototype.setRequestHeader === entry!.patchedSetRequestHeader) {
        prototype.setRequestHeader = entry!.setRequestHeader;
      }
      xhrObservers.delete(prototype);
    }
    signal?.removeEventListener("abort", off);
  };

  if (signal?.aborted) off();
  else signal?.addEventListener("abort", off, { once: true });

  return off;
}

// ============================================================================
// 6. NAVIGATOR.SENDBEACON OBSERVER
// ============================================================================

export function observePageBeacon(
  callback: (event: NetworkObserverEvent) => void,
  { host = window, signal, maxBodyCharacters = Infinity }: ObserverOptions = {},
): () => void {
  const nav = host.navigator;
  if (!nav || typeof nav.sendBeacon !== "function") return () => {};

  const original = nav.sendBeacon.bind(nav);

  nav.sendBeacon = function (url: string | URL, data?: BodyInit | null): boolean {
    const start = performance.now();
    const targetUrl = String(url);
    const result = original(url, data);

    void serializeAnyBody(data, null, maxBodyCharacters).then(({ body, truncated }) => {
      try {
        callback({
          transport: "beacon",
          url: targetUrl,
          method: "POST",
          status: result ? 200 : 0,
          durationMs: Math.round(performance.now() - start),
          requestBody: body,
          requestTruncated: truncated,
          body: null,
          truncated: false,
          ...(result ? {} : { error: "sendBeacon rejected by user agent" }),
        });
      } catch {}
    });

    return result;
  };

  const off = () => {
    nav.sendBeacon = original;
    signal?.removeEventListener("abort", off);
  };

  if (signal?.aborted) off();
  else signal?.addEventListener("abort", off, { once: true });

  return off;
}

// ============================================================================
// 7. WEBSOCKET OBSERVER (FRAMES INBOUND / OUTBOUND COMPLETOS)
// ============================================================================

export function observePageWebSocket(
  callback: (event: NetworkObserverEvent) => void,
  { host = window, signal, maxBodyCharacters = Infinity }: ObserverOptions = {},
): () => void {
  const OriginalWebSocket = host.WebSocket;
  if (typeof OriginalWebSocket !== "function") return () => {};

  const PatchedWebSocket = function (this: WebSocket, url: string | URL, protocols?: string | string[]) {
    const ws = protocols !== undefined ? new OriginalWebSocket(url, protocols) : new OriginalWebSocket(url);
    const targetUrl = String(url);
    const createdAt = performance.now();

    const originalSend = ws.send.bind(ws);
    ws.send = (data: string | ArrayBufferLike | Blob | ArrayBufferView) => {
      void serializeAnyBody(data, null, maxBodyCharacters).then(({ body, truncated }) => {
        try {
          callback({
            transport: "websocket",
            url: targetUrl,
            method: "WS",
            direction: "outbound",
            durationMs: Math.round(performance.now() - createdAt),
            requestBody: body,
            requestTruncated: truncated,
          });
        } catch {}
      });
      return originalSend(data);
    };

    ws.addEventListener("open", () => {
      try {
        callback({
          transport: "websocket",
          url: targetUrl,
          method: "WS",
          status: 101,
          direction: "open",
          durationMs: Math.round(performance.now() - createdAt),
        });
      } catch {}
    });

    ws.addEventListener("message", (ev: MessageEvent) => {
      void serializeAnyBody(ev.data, null, maxBodyCharacters).then(({ body, truncated }) => {
        try {
          callback({
            transport: "websocket",
            url: targetUrl,
            method: "WS",
            direction: "inbound",
            durationMs: Math.round(performance.now() - createdAt),
            body,
            truncated,
          });
        } catch {}
      });
    });

    ws.addEventListener("close", (ev: CloseEvent) => {
      try {
        callback({
          transport: "websocket",
          url: targetUrl,
          method: "WS",
          status: ev.code,
          direction: "close",
          durationMs: Math.round(performance.now() - createdAt),
          ...(ev.reason ? { body: ev.reason } : {}),
        });
      } catch {}
    });

    ws.addEventListener("error", () => {
      try {
        callback({
          transport: "websocket",
          url: targetUrl,
          method: "WS",
          direction: "error",
          durationMs: Math.round(performance.now() - createdAt),
          error: "WebSocket error",
        });
      } catch {}
    });

    return ws;
  } as unknown as typeof WebSocket;

  PatchedWebSocket.prototype = OriginalWebSocket.prototype;
  Object.defineProperties(PatchedWebSocket, {
    CONNECTING: { value: OriginalWebSocket.CONNECTING },
    OPEN: { value: OriginalWebSocket.OPEN },
    CLOSING: { value: OriginalWebSocket.CLOSING },
    CLOSED: { value: OriginalWebSocket.CLOSED },
  });

  host.WebSocket = PatchedWebSocket;

  const off = () => {
    if (host.WebSocket === PatchedWebSocket) host.WebSocket = OriginalWebSocket;
    signal?.removeEventListener("abort", off);
  };

  if (signal?.aborted) off();
  else signal?.addEventListener("abort", off, { once: true });

  return off;
}

// ============================================================================
// 8. EVENTSOURCE (SERVER-SENT EVENTS / SSE) OBSERVER
// ============================================================================

export function observePageEventSource(
  callback: (event: NetworkObserverEvent) => void,
  { host = window, signal, maxBodyCharacters = Infinity }: ObserverOptions = {},
): () => void {
  const OriginalEventSource = host.EventSource;
  if (typeof OriginalEventSource !== "function") return () => {};

  const PatchedEventSource = function (this: EventSource, url: string | URL, init?: EventSourceInit) {
    const es = new OriginalEventSource(url, init);
    const targetUrl = String(url);
    const createdAt = performance.now();

    es.addEventListener("open", () => {
      try {
        callback({
          transport: "eventsource",
          url: targetUrl,
          method: "SSE",
          status: 200,
          direction: "open",
          durationMs: Math.round(performance.now() - createdAt),
          responseContentType: "text/event-stream",
        });
      } catch {}
    });

    es.addEventListener("message", (ev: MessageEvent) => {
      const raw = String(ev.data ?? "");
      try {
        callback({
          transport: "eventsource",
          url: targetUrl,
          method: "SSE",
          direction: "inbound",
          durationMs: Math.round(performance.now() - createdAt),
          responseContentType: "text/event-stream",
          body: maxBodyCharacters === Infinity ? raw : raw.slice(0, maxBodyCharacters),
          truncated: raw.length > maxBodyCharacters,
        });
      } catch {}
    });

    es.addEventListener("error", () => {
      try {
        callback({
          transport: "eventsource",
          url: targetUrl,
          method: "SSE",
          direction: "error",
          durationMs: Math.round(performance.now() - createdAt),
          error: "EventSource error or stream closed",
        });
      } catch {}
    });

    return es;
  } as unknown as typeof EventSource;

  PatchedEventSource.prototype = OriginalEventSource.prototype;
  Object.defineProperties(PatchedEventSource, {
    CONNECTING: { value: OriginalEventSource.CONNECTING },
    OPEN: { value: OriginalEventSource.OPEN },
    CLOSED: { value: OriginalEventSource.CLOSED },
  });

  host.EventSource = PatchedEventSource;

  const off = () => {
    if (host.EventSource === PatchedEventSource) host.EventSource = OriginalEventSource;
    signal?.removeEventListener("abort", off);
  };

  if (signal?.aborted) off();
  else signal?.addEventListener("abort", off, { once: true });

  return off;
}

// ============================================================================
// 9. OBSERVADOR GLOBAL UNIFICADO (WINDOW + SAME-ORIGIN IFRAMES DINÂMICOS)
// ============================================================================

export interface AllNetworkObserverOptions extends ObserverOptions {
  includeIframes?: boolean;
}

export function observeAllNetwork(
  callback: (event: NetworkObserverEvent) => void,
  options: AllNetworkObserverOptions = {},
): () => void {
  const { host = window, signal, includeIframes = true, maxBodyCharacters = Infinity } = options;
  const cleanups = new Set<() => void>();

  const attachToWindow = (targetWin: Window & typeof globalThis) => {
    try {
      // Testa acesso same-origin antes de instalar patches no iframe
      void targetWin.document;
    } catch {
      return;
    }

    const opts: ObserverOptions = { host: targetWin, signal, maxBodyCharacters };
    cleanups.add(observePageFetch(callback, opts));
    cleanups.add(observePageXHR(callback, opts));
    cleanups.add(observePageBeacon(callback, opts));
    cleanups.add(observePageWebSocket(callback, opts));
    cleanups.add(observePageEventSource(callback, opts));
  };

  attachToWindow(host);

  let observer: MutationObserver | null = null;
  if (includeIframes && host.document) {
    host.document.querySelectorAll("iframe").forEach((iframe) => {
      if (iframe.contentWindow) attachToWindow(iframe.contentWindow as Window & typeof globalThis);
    });

    observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node instanceof host.HTMLIFrameElement) {
            if (node.contentWindow) attachToWindow(node.contentWindow as Window & typeof globalThis);
            node.addEventListener(
              "load",
              () => {
                if (node.contentWindow) attachToWindow(node.contentWindow as Window & typeof globalThis);
              },
              { once: true },
            );
          }
        }
      }
    });

    observer.observe(host.document.documentElement, { childList: true, subtree: true });
  }

  const off = () => {
    observer?.disconnect();
    for (const fn of cleanups) fn();
    cleanups.clear();
    signal?.removeEventListener("abort", off);
  };

  if (signal?.aborted) off();
  else signal?.addEventListener("abort", off, { once: true });

  return off;
}
