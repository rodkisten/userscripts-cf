// TikTok Safari Cleaner: removes app-install prompts and sponsored feed items.
// Runs in the page execution world to intercept fetch/XHR feed payloads and DOM injections.

export interface ScriptRuntimeContext {
  onDispose?: (cleanup: () => void) => void;
  logError?: (error: unknown, meta?: Record<string, unknown>) => void;
}

interface SingletonHandle {
  version: string;
  dispose: () => void;
}

const SCRIPT_VERSION = "0.2.0";
const SINGLETON_KEY = Symbol.for("rod.tiktok-safari-cleaner.instance");
const BLOCKED_ATTR = "data-rod-tiktok-hidden";
const BLOCKED_SELECTOR = `[${BLOCKED_ATTR}]`;
const RUNTIME_GUARD_SELECTOR = "[data-rod-runtime], [data-rod-dock]";

const AD_KEYS = new Set(["is_ad", "is_ads", "is_sponsored", "is_advertisement"]);
const AD_TYPE_KEYS = new Set(["type", "content_type", "item_type"]);
const AD_VALUES = new Set(["ad", "ads", "advertisement", "sponsored"]);

const APP_URL_RE =
  /^(?:itms-apps:|market:|snssdk\d+:|musically:|tiktok:|https?:\/\/(?:apps\.apple\.com|itunes\.apple\.com|play\.google\.com|vm\.tiktok\.com\/app)\/)/i;

const PROMPT_RE =
  /(?:download|install|open|get|baixar|instalar|abrir).{0,30}(?:the\s+)?(?:app|aplicativo|tiktok)|(?:app|aplicativo).{0,30}(?:download|install|baixar|instalar)/i;

const FEED_PATH_RE =
  /\/(?:api\/)?(?:recommend|feed|item_list|post\/item_list|related\/item_list)(?:\/|$)/i;

const INTERACTIVE_UI_SELECTOR =
  'a[href],button,[role="button"],[class*="banner" i],[class*="modal" i],[class*="popup" i]';

const SPONSORED_NODE_SELECTOR =
  '[data-e2e*="ad-"],[data-e2e*="sponsored"],[class*="sponsored" i]';

const FEED_CARD_SELECTOR = '[data-e2e="recommend-list-item-container"],article';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isAdItem(item: unknown): boolean {
  if (!isRecord(item)) {
    return false;
  }
  for (const [rawKey, value] of Object.entries(item)) {
    const key = rawKey.toLowerCase();
    if (AD_KEYS.has(key) && (value === true || value === 1 || value === "1")) {
      return true;
    }
    if (
      AD_TYPE_KEYS.has(key) &&
      typeof value === "string" &&
      AD_VALUES.has(value.toLowerCase())
    ) {
      return true;
    }
    if (key === "ad_info" && isRecord(value)) {
      return true;
    }
  }
  return false;
}

export function filterFeedPayload<T>(value: T, depth = 0): T {
  if (depth > 12 || typeof value !== "object" || value === null) {
    return value;
  }
  if (Array.isArray(value)) {
    const filtered = value
      .filter((entry) => !isAdItem(entry))
      .map((entry) => filterFeedPayload(entry, depth + 1));
    return filtered as unknown as T;
  }
  if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (typeof child === "object" && child !== null) {
        (value as Record<string, unknown>)[key] = filterFeedPayload(child, depth + 1);
      }
    }
  }
  return value;
}

export function isFeedRequestUrl(url: unknown): boolean {
  if (typeof url !== "string" && !(url instanceof URL)) {
    return false;
  }
  try {
    const parsed = new URL(String(url), window.location.href);
    return FEED_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

function hideElement(el: HTMLElement): void {
  if (el.hasAttribute(BLOCKED_ATTR) || el.closest(RUNTIME_GUARD_SELECTOR)) {
    return;
  }
  el.setAttribute(BLOCKED_ATTR, "1");
  el.style.setProperty("display", "none", "important");
}

function isSafeToHideContainer(el: HTMLElement): boolean {
  // Never hide containers holding core media or user input controls.
  if (el.querySelector("video, textarea, input, [contenteditable='true']")) {
    return false;
  }
  const text = (el.innerText || el.getAttribute("aria-label") || "").trim();
  return text.length > 0 && text.length < 120 && PROMPT_RE.test(text);
}

export function cleanDomSubtree(root: ParentNode = document): void {
  const candidates = root.querySelectorAll?.(INTERACTIVE_UI_SELECTOR);
  if (candidates) {
    for (const node of candidates) {
      if (!(node instanceof HTMLElement) || node.closest(BLOCKED_SELECTOR)) {
        continue;
      }
      if (node.closest(RUNTIME_GUARD_SELECTOR)) {
        continue;
      }
      const href = node instanceof HTMLAnchorElement ? node.href : "";
      if (href && APP_URL_RE.test(href)) {
        hideElement(node);
        continue;
      }
      if (isSafeToHideContainer(node)) {
        hideElement(node);
      }
    }
  }

  const sponsoredNodes = root.querySelectorAll?.(SPONSORED_NODE_SELECTOR);
  if (sponsoredNodes) {
    for (const node of sponsoredNodes) {
      if (!(node instanceof HTMLElement) || node.closest(RUNTIME_GUARD_SELECTOR)) {
        continue;
      }
      const card = node.closest<HTMLElement>(FEED_CARD_SELECTOR) ?? node;
      hideElement(card);
    }
  }
}

function extractRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}

export default {
  init(ctx?: ScriptRuntimeContext): () => void {
    const win = window as Window & { [SINGLETON_KEY]?: SingletonHandle };

    // Dispose any prior active instance before patching globals.
    const existing = win[SINGLETON_KEY];
    if (existing) {
      try {
        existing.dispose();
      } catch (err) {
        ctx?.logError?.(err, { phase: "dispose-previous", version: existing.version });
      }
    }

    const nativeFetch = win.fetch.bind(win);
    const rawFetch = win.fetch;
    const nativeOpen = win.open.bind(win);
    const rawOpen = win.open;
    const nativePushState = history.pushState.bind(history);
    const rawPushState = history.pushState;
    const nativeReplaceState = history.replaceState.bind(history);
    const rawReplaceState = history.replaceState;
    const rawXhrOpen = XMLHttpRequest.prototype.open;
    const rawXhrSend = XMLHttpRequest.prototype.send;

    const xhrUrlMap = new WeakMap<XMLHttpRequest, string>();
    const xhrHookedSet = new WeakSet<XMLHttpRequest>();
    const pendingRoots = new Set<ParentNode>();
    let rafId: number | null = null;
    let disposed = false;

    const flushCleanQueue = (): void => {
      rafId = null;
      if (disposed) {
        return;
      }
      if (pendingRoots.has(document)) {
        pendingRoots.clear();
        cleanDomSubtree(document);
        return;
      }
      for (const root of pendingRoots) {
        if (root instanceof Element && !root.isConnected) {
          continue;
        }
        cleanDomSubtree(root);
      }
      pendingRoots.clear();
    };

    const scheduleClean = (root: ParentNode = document): void => {
      if (disposed) {
        return;
      }
      pendingRoots.add(root);
      if (rafId === null) {
        rafId = window.requestAnimationFrame(flushCleanQueue);
      }
    };

    const onDocumentClick = (event: MouseEvent): void => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      if (anchor && APP_URL_RE.test(anchor.href)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };

    const patchedOpen: typeof window.open = function (url, target, features) {
      if (url !== undefined && APP_URL_RE.test(String(url))) {
        return null;
      }
      return nativeOpen(url, target, features);
    };

    const patchedFetch: typeof window.fetch = async function (input, init) {
      const response = await nativeFetch(input, init);
      const url = extractRequestUrl(input);

      if (
        disposed ||
        !isFeedRequestUrl(url) ||
        !response.ok ||
        !/application\/json|text\/plain/i.test(response.headers.get("content-type") || "")
      ) {
        return response;
      }

      try {
        const rawJson: unknown = await response.clone().json();
        const cleaned = filterFeedPayload(rawJson);
        const headers = new Headers(response.headers);
        headers.delete("content-length");
        headers.delete("content-encoding");

        const synthetic = new Response(JSON.stringify(cleaned), {
          status: response.status,
          statusText: response.statusText,
          headers,
        });

        // Preserve original response metadata expected by page scripts.
        Object.defineProperties(synthetic, {
          url: { value: response.url, configurable: true },
          type: { value: response.type, configurable: true },
          redirected: { value: response.redirected, configurable: true },
        });

        return synthetic;
      } catch {
        return response;
      }
    };

    const patchedXhrOpen: typeof XMLHttpRequest.prototype.open = function (
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null,
    ): void {
      xhrUrlMap.set(this, String(url));
      rawXhrOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
    };

    const patchedXhrSend: typeof XMLHttpRequest.prototype.send = function (
      this: XMLHttpRequest,
      body?: Document | XMLHttpRequestBodyInit | null,
    ): void {
      const requestUrl = xhrUrlMap.get(this);
      if (!disposed && isFeedRequestUrl(requestUrl) && !xhrHookedSet.has(this)) {
        xhrHookedSet.add(this);
        this.addEventListener(
          "load",
          () => {
            if (disposed || !isFeedRequestUrl(xhrUrlMap.get(this))) {
              return;
            }
            try {
              if (
                this.responseType !== "" &&
                this.responseType !== "text" &&
                this.responseType !== "json"
              ) {
                return;
              }
              const original: unknown =
                this.responseType === "json"
                  ? this.response
                  : JSON.parse(this.responseText);

              const cloned =
                typeof structuredClone === "function"
                  ? structuredClone(original)
                  : JSON.parse(JSON.stringify(original));
              const cleaned = filterFeedPayload(cloned);
              const serialized = JSON.stringify(cleaned);

              Object.defineProperty(this, "response", {
                configurable: true,
                get: () => (this.responseType === "json" ? cleaned : serialized),
              });
              if (this.responseType === "" || this.responseType === "text") {
                Object.defineProperty(this, "responseText", {
                  configurable: true,
                  get: () => serialized,
                });
              }
            } catch {
              // Non-configurable native response: DOM observer fallback handles remaining cards.
            }
          },
          { once: true },
        );
      }
      rawXhrSend.call(this, body ?? null);
    };

    const patchedPushState: typeof history.pushState = function (data, unused, url) {
      nativePushState(data, unused, url);
      scheduleClean(document);
    };

    const patchedReplaceState: typeof history.replaceState = function (data, unused, url) {
      nativeReplaceState(data, unused, url);
      scheduleClean(document);
    };

    const observer = new MutationObserver((records) => {
      if (disposed) {
        return;
      }
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element) || node.closest(RUNTIME_GUARD_SELECTOR)) {
            continue;
          }
          scheduleClean(node);
          if (node.matches("a,button,[role='button']") && node.parentElement) {
            scheduleClean(node.parentElement);
          }
        }
      }
    });

    win.open = patchedOpen;
    win.fetch = patchedFetch;
    XMLHttpRequest.prototype.open = patchedXhrOpen;
    XMLHttpRequest.prototype.send = patchedXhrSend;
    history.pushState = patchedPushState;
    history.replaceState = patchedReplaceState;

    document.addEventListener("click", onDocumentClick, true);
    window.addEventListener("popstate", () => scheduleClean(document));

    const observeTarget = document.documentElement || document;
    observer.observe(observeTarget, { childList: true, subtree: true });
    cleanDomSubtree(document);

    const onPopState = (): void => scheduleClean(document);
    window.addEventListener("popstate", onPopState);

    const dispose = (): void => {
      if (disposed) {
        return;
      }
      disposed = true;

      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      pendingRoots.clear();
      observer.disconnect();

      document.removeEventListener("click", onDocumentClick, true);
      window.removeEventListener("popstate", onPopState);

      if (win.fetch === patchedFetch) {
        win.fetch = rawFetch;
      }
      if (win.open === patchedOpen) {
        win.open = rawOpen;
      }
      if (history.pushState === patchedPushState) {
        history.pushState = rawPushState;
      }
      if (history.replaceState === patchedReplaceState) {
        history.replaceState = rawReplaceState;
      }
      if (XMLHttpRequest.prototype.open === patchedXhrOpen) {
        XMLHttpRequest.prototype.open = rawXhrOpen;
      }
      if (XMLHttpRequest.prototype.send === patchedXhrSend) {
        XMLHttpRequest.prototype.send = rawXhrSend;
      }

      document.querySelectorAll<HTMLElement>(BLOCKED_SELECTOR).forEach((el) => {
        el.style.removeProperty("display");
        el.removeAttribute(BLOCKED_ATTR);
      });

      if (win[SINGLETON_KEY]?.dispose === dispose) {
        delete win[SINGLETON_KEY];
      }
    };

    win[SINGLETON_KEY] = { version: SCRIPT_VERSION, dispose };
    ctx?.onDispose?.(dispose);
    return dispose;
  },
};
