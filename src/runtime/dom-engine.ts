import { emitRuntimeDiagnostic } from "@/runtime/diagnostic-events.js";

export interface DomEngineOptions {
  root?: ParentNode & EventTarget;
  signal?: AbortSignal;
  maxEntries?: number;
  owner?: string;
  host?: Window & typeof globalThis;
}

export interface DomEngineStats {
  hits: number;
  misses: number;
  invalidations: number;
}

export interface ScopedQuery {
  querySelector<K extends keyof HTMLElementTagNameMap>(selector: K): HTMLElementTagNameMap[K] | null;
  querySelector<K extends keyof SVGElementTagNameMap>(selector: K): SVGElementTagNameMap[K] | null;
  querySelector<E extends Element = Element>(selector: string): E | null;
  querySelectorAll<K extends keyof HTMLElementTagNameMap>(selector: K): NodeListOf<HTMLElementTagNameMap[K]>;
  querySelectorAll<K extends keyof SVGElementTagNameMap>(selector: K): NodeListOf<SVGElementTagNameMap[K]>;
  querySelectorAll<E extends Element = Element>(selector: string): NodeListOf<E>;
  closest<E extends Element = Element>(selector: string): E | null;
}

export interface WaitForOptions {
  scope?: ParentNode & EventTarget;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface DomEngine {
  getElementById(id: string): HTMLElement | null;
  one(selector: string, scope?: ParentNode & EventTarget): Element | null;
  all(selector: string, scope?: ParentNode & EventTarget): Element[];
  querySelector<K extends keyof HTMLElementTagNameMap>(selector: K): HTMLElementTagNameMap[K] | null;
  querySelector<K extends keyof SVGElementTagNameMap>(selector: K): SVGElementTagNameMap[K] | null;
  querySelector<E extends Element = Element>(selector: string): E | null;
  querySelectorAll<K extends keyof HTMLElementTagNameMap>(selector: K): NodeListOf<HTMLElementTagNameMap[K]>;
  querySelectorAll<K extends keyof SVGElementTagNameMap>(selector: K): NodeListOf<SVGElementTagNameMap[K]>;
  querySelectorAll<E extends Element = Element>(selector: string): NodeListOf<E>;
  closest<E extends Element = Element>(element: Element, selector: string): E | null;
  scope(element: ParentNode & EventTarget): ScopedQuery;
  waitFor(selector: string, options?: WaitForOptions): Promise<Element>;
  invalidate(): void;
  readonly stats: DomEngineStats;
  dispose(): void;
}

type CacheObserver = {
  observer: MutationObserver;
  listeners: Set<(records: MutationRecord[]) => void>;
};

// Versioned registries share only observer infrastructure, never engine state.
function sharedDomRegistry<K extends object, V>(name: string): WeakMap<K, V> {
  const key = Symbol.for("rodkisten.userscripts.dom.v1." + name);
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

const cacheObservers = sharedDomRegistry<Node, CacheObserver>("cache");

function subscribeCacheObserver(root: Node, invalidate: (records: MutationRecord[]) => void) {
  let group = cacheObservers.get(root);
  if (!group) {
    const listeners = new Set<(records: MutationRecord[]) => void>();
    const observer = new MutationObserver((records) => {
      for (const listener of listeners) listener(records);
    });
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["id", "class", "data-testid"] });
    group = { observer, listeners };
    cacheObservers.set(root, group);
  }
  const shared = group;
  shared.listeners.add(invalidate);
  return {
    synchronize() {
      const records = shared.observer.takeRecords();
      if (records.length) {
        for (const listener of shared.listeners) listener(records);
      }
    },
    disconnect() {
      shared.listeners.delete(invalidate);
      if (!shared.listeners.size) {
        shared.observer.disconnect();
        cacheObservers.delete(root);
      }
    },
  };
}

type Waiter = { check: () => void; cancel: () => void };
const waitGroups = sharedDomRegistry<ParentNode, { observer: MutationObserver; waiters: Set<Waiter> }>("wait");

// Shared DOM query engine. Strict mode invalidates on mutations before serving cache.
export function createDomEngine({
  root = document,
  signal,
  maxEntries = 256,
  owner = "unknown",
  host,
}: DomEngineOptions = {}): DomEngine {
  const cache = new Map<string, Element | Element[]>();
  let disposed = false;
  const stats: DomEngineStats = { hits: 0, misses: 0, invalidations: 0 };
  let observer: ReturnType<typeof subscribeCacheObserver> | null = null;
  // Cache only simple selectors whose matches depend on tree structure and attributes.
  // Stateful pseudo-classes and escaped/complex selectors use the native path.
  function cacheable(selector: string): boolean {
    return (root as Node).nodeType === 9 && (
      /^[a-zA-Z0-9_.*#-]+$/.test(selector) ||
      /^(?:[a-zA-Z][a-zA-Z0-9-]*)?\[data-testid=(?:"[a-zA-Z0-9_-]+"|'[a-zA-Z0-9_-]+')\]$/.test(selector)
    );
  }
  function ensureObserver(): void {
    if (observer || disposed || signal?.aborted || maxEntries <= 0 || typeof MutationObserver !== "function") return;
    observer = subscribeCacheObserver(root as Node, invalidateRecords);
  }
  const reportedMisses = new Map<string, { at: number; count: number }>();
  const eventHost = host || (root as Document).defaultView || undefined;

  function reportMiss(
    operation: "querySelector" | "querySelectorAll" | "closest" | "getElementById",
    selector: string,
  ): void {
    const key = `${operation}:${selector}`;
    const now = Date.now();
    const previous = reportedMisses.get(key);
    const count = (previous?.count ?? 0) + 1;
    if (previous && now - previous.at < 5_000) {
      previous.count = count;
      return;
    }
    reportedMisses.set(key, { at: now, count });
    if (reportedMisses.size > 256) reportedMisses.delete(reportedMisses.keys().next().value!);
    if (!eventHost) return;
    emitRuntimeDiagnostic(
      root,
      {
        kind: "dom-miss",
        script: owner,
        source: "runtime.dom",
        operation,
        selector,
        count,
      },
      eventHost,
    );
  }

  function checked<T>(
    operation: "querySelector" | "querySelectorAll" | "closest" | "getElementById",
    selector: string,
    run: () => T,
  ): T {
    try {
      return run();
    } catch (error) {
      if (eventHost)
        emitRuntimeDiagnostic(
          root,
          {
            kind: "error",
            script: owner,
            source: "runtime.dom",
            operation,
            selector,
            message: error instanceof Error ? error.message : String(error),
            stack: error instanceof Error ? error.stack : undefined,
          },
          eventHost,
        );
      throw error;
    }
  }

  function invalidate(): void {
    if (!cache.size) return;
    stats.invalidations++;
    cache.clear();
  }

  function invalidateRecords(records: MutationRecord[]): void {
    if (!cache.size) return;
    if (records.some((record) => record.type !== "attributes")) {
      invalidate();
      return;
    }
    const attributes = new Set(records.map((record) => record.attributeName));
    let changed = false;
    for (const key of cache.keys()) {
      const selector = key.slice(4);
      if (
        (attributes.has("id") && selector.includes("#")) ||
        (attributes.has("class") && selector.includes(".")) ||
        (attributes.has("data-testid") && selector.includes("[data-testid="))
      ) {
        cache.delete(key);
        changed = true;
      }
    }
    if (changed) stats.invalidations++;
  }

  function synchronize(): void {
    observer?.synchronize();
  }

  function lookup(selector: string, scopeNode: ParentNode, many: false): Element | null;
  function lookup(selector: string, scopeNode: ParentNode, many: true): Element[];
  function lookup(selector: string, scopeNode: ParentNode, many: boolean): Element | Element[] | null {
    const useCache = scopeNode === root && cacheable(selector);
    if (useCache) ensureObserver();
    if (!useCache || !observer || disposed) {
      const value = many
        ? Array.from(checked("querySelectorAll", selector, () => scopeNode.querySelectorAll(selector)))
        : checked("querySelector", selector, () => scopeNode.querySelector(selector));
      if (Array.isArray(value) ? value.length === 0 : value === null)
        reportMiss(many ? "querySelectorAll" : "querySelector", selector);
      return value;
    }
    synchronize();
    const key = (many ? "all:" : "one:") + selector;
    if (cache.has(key)) {
      stats.hits++;
      const value = cache.get(key)!;
      cache.delete(key);
      cache.set(key, value);
      return many ? Array.from(value as Element[]) : (value as Element | null);
    }
    stats.misses++;
    const value = many
      ? Array.from(checked("querySelectorAll", selector, () => scopeNode.querySelectorAll(selector)))
      : checked("querySelector", selector, () => scopeNode.querySelector(selector));
    if (Array.isArray(value) ? value.length === 0 : value === null)
      reportMiss(many ? "querySelectorAll" : "querySelector", selector);
    if (maxEntries > 0 && value !== null) {
      cache.set(key, value);
      while (cache.size > maxEntries) {
        const firstKey = cache.keys().next().value;
        if (firstKey !== undefined) {
          cache.delete(firstKey);
        } else {
          break;
        }
      }
    }
    return many ? Array.from(value as Element[]) : (value as Element | null);
  }

  function one(selector: string, scopeNode: ParentNode & EventTarget = root): Element | null {
    return lookup(selector, scopeNode, false);
  }

  function all(selector: string, scopeNode: ParentNode & EventTarget = root): Element[] {
    return lookup(selector, scopeNode, true);
  }

  const ownedWaiters = new Set<Waiter>();

  function waitFor(
    selector: string,
    { scope: scopeNode = root, signal: ownSignal = signal, timeoutMs = 0 }: WaitForOptions = {},
  ): Promise<Element> {
    if (disposed || ownSignal?.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
    const found = one(selector, scopeNode);
    if (found) return Promise.resolve(found);

    return new Promise((resolve, reject) => {
      let done = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let group = waitGroups.get(scopeNode);
      if (!group) {
        const waiters = new Set<Waiter>();
        const watcher = new MutationObserver(() => {
          for (const waiter of [...waiters]) waiter.check();
        });
        watcher.observe(scopeNode as Node, { childList: true, subtree: true, attributes: true });
        group = { observer: watcher, waiters };
        waitGroups.set(scopeNode, group);
      }
      const activeGroup = group;
      const abort = () => finish(new DOMException("Aborted", "AbortError"));
      const waiter: Waiter = {
        cancel: abort,
        check() {
          try {
            const value = checked("querySelector", selector, () => scopeNode.querySelector(selector));
            if (value) finish(value);
          } catch (error) {
            finish(error instanceof Error ? error : new Error(String(error)));
          }
        },
      };
      function finish(value: Element | Error): void {
        if (done) return;
        done = true;
        ownedWaiters.delete(waiter);
        activeGroup.waiters.delete(waiter);
        if (!activeGroup.waiters.size) {
          activeGroup.observer.disconnect();
          waitGroups.delete(scopeNode);
        }
        if (timer !== undefined) clearTimeout(timer);
        ownSignal?.removeEventListener("abort", abort);
        if (value instanceof Error) reject(value);
        else resolve(value);
      }
      ownedWaiters.add(waiter);
      activeGroup.waiters.add(waiter);
      ownSignal?.addEventListener("abort", abort, { once: true });
      if (ownSignal?.aborted) return abort();
      if (timeoutMs > 0) timer = setTimeout(() => finish(new Error("DOM query timeout")), timeoutMs);
      waiter.check();
    });
  }

  function dispose(): void {
    disposed = true;
    for (const waiter of [...ownedWaiters]) waiter.cancel();
    observer?.disconnect();
    observer = null;
    cache.clear();
    signal?.removeEventListener("abort", dispose);
  }
  signal?.addEventListener("abort", dispose, { once: true });

  // Native aliases preserve DOM return types, including NodeListOf and .item().
  // The array-returning all() helper remains available for cached snapshots.
  function querySelector<K extends keyof HTMLElementTagNameMap>(selector: K): HTMLElementTagNameMap[K] | null;
  function querySelector<K extends keyof SVGElementTagNameMap>(selector: K): SVGElementTagNameMap[K] | null;
  function querySelector<E extends Element = Element>(selector: string): E | null;
  function querySelector(selector: string): Element | null {
    const value = checked("querySelector", selector, () => root.querySelector(selector));
    if (!value) reportMiss("querySelector", selector);
    return value;
  }

  function querySelectorAll<K extends keyof HTMLElementTagNameMap>(
    selector: K,
  ): NodeListOf<HTMLElementTagNameMap[K]>;
  function querySelectorAll<K extends keyof SVGElementTagNameMap>(
    selector: K,
  ): NodeListOf<SVGElementTagNameMap[K]>;
  function querySelectorAll<E extends Element = Element>(selector: string): NodeListOf<E>;
  function querySelectorAll(selector: string): NodeListOf<Element> {
    const value = checked("querySelectorAll", selector, () => root.querySelectorAll(selector));
    if (!value.length) reportMiss("querySelectorAll", selector);
    return value;
  }

  function closest<E extends Element = Element>(element: Element, selector: string): E | null {
    const value = checked("closest", selector, () => element.closest<E>(selector));
    if (!value) reportMiss("closest", selector);
    return value;
  }

  // Scoped native signatures for Element/DocumentFragment calls.
  // Preserve the native NodeList, rather than returning the cached array snapshot.
  const scoped = new WeakMap<ParentNode, ScopedQuery>();

  function scope(element: ParentNode & EventTarget): ScopedQuery {
    if (
      !element ||
      typeof element.querySelector !== "function" ||
      typeof element.querySelectorAll !== "function"
    ) {
      throw new TypeError("Expected an Element, Document or DocumentFragment");
    }
    let helper = scoped.get(element);
    if (!helper) {
      helper = Object.freeze({
        querySelector: ((selector: string) => {
          const value = checked("querySelector", selector, () => element.querySelector(selector));
          if (!value) reportMiss("querySelector", selector);
          return value;
        }) as ScopedQuery["querySelector"],
        querySelectorAll: ((selector: string) => {
          const value = checked("querySelectorAll", selector, () => element.querySelectorAll(selector));
          if (!value.length) reportMiss("querySelectorAll", selector);
          return value;
        }) as ScopedQuery["querySelectorAll"],
        closest: ((selector: string) => {
          if (!eventHost || !(element instanceof eventHost.Element)) {
            throw new TypeError("closest() requires an Element scope");
          }
          return closest(element as Element, selector);
        }) as ScopedQuery["closest"],
      });
      scoped.set(element, helper);
    }
    return helper;
  }

  function getElementById(id: string): HTMLElement | null {
    const doc = (root as Node).nodeType === 9 ? (root as Document) : (root as Node).ownerDocument;
    if (!doc) throw new TypeError("getElementById requires a document");
    const value = checked("getElementById", id, () => doc.getElementById(id));
    if (!value) reportMiss("getElementById", id);
    return value;
  }

  return Object.freeze({
    getElementById,
    one,
    all,
    querySelector,
    querySelectorAll,
    closest,
    scope,
    waitFor,
    invalidate,
    stats,
    dispose,
  });
}
