import { store, type Store } from "@/runtime/broto/store.js";

/** Namespace-scoped state shared by modules belonging to one userscript instance. */
export type RuntimeStore = Store<Record<string, unknown>>;

type RuntimeScope = {
  readonly id: string;
  readonly signal: AbortSignal;
};

const storesByScope = new WeakMap<object, Map<string, RuntimeStore>>();
const facadeCache = new WeakMap<object, object>();
const revisionsByStore = new WeakMap<object, { value: number }>();

/** Returns the Broto store for a namespace, isolated to its script lifecycle. */
export function getRuntimeStore(scope: RuntimeScope, namespace: string): RuntimeStore {
  const key = namespace.trim();
  if (!key) throw new Error("Runtime store namespace cannot be empty");
  if (scope.signal.aborted) throw new Error("Cannot access a disposed userscript runtime");

  let stores = storesByScope.get(scope as object);
  if (!stores) {
    stores = new Map();
    storesByScope.set(scope as object, stores);
    scope.signal.addEventListener(
      "abort",
      () => {
        storesByScope.delete(scope as object);
        stores?.clear();
      },
      { once: true },
    );
  }

  let current = stores.get(key);
  if (!current) {
    current = store<Record<string, unknown>>({}, { name: `${scope.id}:${key}` });
    const revision = { value: 0 };
    revisionsByStore.set(current as object, revision);
    current.subscribe(() => {
      revision.value += 1;
    });
    stores.set(key, current);
  }
  return current;
}

/** Stable scalar snapshot consumed by React's external-store adapter. */
export function getRuntimeStoreRevision(runtime: RuntimeStore): number {
  return revisionsByStore.get(runtime as object)?.value ?? 0;
}

/** Creates a named slice once and returns its reactive branch for the caller. */
export function createStoreSlice<State extends Record<string, unknown>>(
  runtime: RuntimeStore,
  name: string,
  initialState: State,
): Store<State> {
  if (!name.trim()) throw new Error("Runtime store slice name cannot be empty");

  const existing = runtime.get(name);
  if (existing) return existing as Store<State>;

  runtime.patch({ [name]: initialState }, { cause: `slice:create:${name}` });
  return runtime.get(name) as Store<State>;
}

/**
 * Exposes direct properties over a Broto store during legacy module migration.
 * Reads unwrap signal leaves, nested objects remain live facades and writes
 * flow through Broto signals or path setters.
 */
export function createStoreFacade<State extends Record<string, unknown>>(source: Store<State>): State {
  const cached = facadeCache.get(source as object);
  if (cached) return cached as State;

  const facade = new Proxy(source as unknown as Record<PropertyKey, unknown>, {
    get(target, property) {
      // Proxy invariants require the exact value of frozen own data properties.
      const descriptor = Reflect.getOwnPropertyDescriptor(target, property);
      if (descriptor && !descriptor.configurable) {
        if ("value" in descriptor && !descriptor.writable) {
          return descriptor.value;
        }
        if ("get" in descriptor && descriptor.get === undefined) {
          return undefined;
        }
      }
      if (property === "toJSON") return () => source.snapshot();
      if (property === Symbol.toStringTag) return "BrotoStoreFacade";

      const value = Reflect.get(target, property);
      if (typeof value !== "function") return value;
      if (typeof (value as { snapshot?: unknown }).snapshot === "function") {
        return createStoreFacade(value as Store<Record<string, unknown>>);
      }
      if (typeof (value as { set?: unknown }).set === "function") {
        return (value as () => unknown)();
      }
      return value;
    },
    set(target, property, nextValue) {
      const current = Reflect.get(target, property);
      if (
        typeof current === "function" &&
        typeof (current as { snapshot?: unknown }).snapshot === "function"
      ) {
        (current as Store<Record<string, unknown>>).set(nextValue as Record<string, unknown>);
        return true;
      }
      if (typeof current === "function" && typeof (current as { set?: unknown }).set === "function") {
        (current as unknown as { set(value: unknown): void }).set(nextValue);
        return true;
      }
      source.setPath([property], nextValue, { cause: "facade:set" });
      return true;
    },
  });

  facadeCache.set(source as object, facade);
  return facade as State;
}
