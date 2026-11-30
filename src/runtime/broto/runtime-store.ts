import { store, type Store } from "@/runtime/broto/store.js";

/** Namespace-scoped state shared by modules belonging to one userscript instance. */
export type RuntimeStore = Store<Record<string, unknown>>;

type RuntimeScope = {
  readonly id: string;
  readonly signal: AbortSignal;
};

const storesByScope = new WeakMap<object, Map<string, RuntimeStore>>();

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
    stores.set(key, current);
  }
  return current;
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
