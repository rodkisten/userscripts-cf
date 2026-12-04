export interface CapabilityInstance<T> {
  api: T;
  dispose?: () => void | Promise<void>;
}

export interface AnyCapability<T = any> {
  readonly id: string;
  readonly dependencies?: readonly AnyCapability[];
  create(context: any, signal: AbortSignal): CapabilityInstance<T> | Promise<CapabilityInstance<T>>;
}

export type DependencyContext<Deps extends readonly AnyCapability[] | undefined> =
  readonly AnyCapability[] extends Deps
    ? Readonly<Record<string, unknown>>
    : Deps extends readonly AnyCapability[]
      ? {
          readonly [D in Deps[number] as D["id"]]: D extends AnyCapability<infer T> ? T : never;
        }
      : Readonly<Record<never, never>>;

export interface Capability<
  T = unknown,
  Deps extends readonly AnyCapability[] = readonly AnyCapability[],
  Id extends string = string,
> {
  readonly id: Id;
  readonly dependencies?: Deps;
  create(
    context: DependencyContext<Deps>,
    signal: AbortSignal,
  ): CapabilityInstance<T> | Promise<CapabilityInstance<T>>;
}

export type CapabilityMap = Readonly<Record<string, AnyCapability>>;
export type CapabilityContext<C extends CapabilityMap> = {
  readonly [K in keyof C]: C[K] extends AnyCapability<infer T> ? T : never;
};

export function defineCapability<
  T,
  const Deps extends readonly AnyCapability[] = readonly [],
  const Id extends string = string,
>(capability: Capability<T, Deps, Id>): Capability<T, Deps, Id> {
  return capability;
}

export function resolveCapabilities(capabilities: readonly AnyCapability[]): AnyCapability[] {
  const ordered: AnyCapability[] = [];
  const seen = new Map<string, AnyCapability>();
  const active = new Set<string>();
  function visit(capability: AnyCapability, chain: string[]) {
    if (!capability.id || capability.id === "__proto__") throw new Error("BROTO E101: Invalid capability ID");
    if (active.has(capability.id))
      throw new Error("BROTO E102: Cycle: " + [...chain, capability.id].join(" -> "));
    const existing = seen.get(capability.id);
    if (existing) {
      if (existing !== capability) throw new Error("BROTO E103: Conflicting capability: " + capability.id);
      return;
    }
    active.add(capability.id);
    for (const dependency of capability.dependencies ?? []) visit(dependency, [...chain, capability.id]);
    active.delete(capability.id);
    seen.set(capability.id, capability);
    ordered.push(capability);
  }
  for (const capability of capabilities) visit(capability, []);
  return ordered;
}

export async function initializeCapabilities<C extends CapabilityMap>(capabilities: C, lifetime?: AbortSignal) {
  for (const key of Object.keys(capabilities)) {
    if (key === "__proto__") throw new Error("BROTO E105: Forbidden capability key __proto__");
  }
  const ordered = resolveCapabilities(Object.values(capabilities));
  const controller = new AbortController();
  if (lifetime?.aborted) controller.abort();
  lifetime?.addEventListener("abort", abort, { once: true });
  const instances = new Map<AnyCapability, CapabilityInstance<unknown>>();
  const resolved: Record<string, unknown> = Object.create(null);
  let disposal: Promise<void> | undefined;
  function abort() {
    controller.abort();
  }
  function dispose(): Promise<void> {
    return (disposal ??= Promise.resolve().then(async () => {
      abort();
      lifetime?.removeEventListener("abort", abort);
      const errors: unknown[] = [];
      for (const instance of [...instances.values()].reverse()) {
        try {
          await instance.dispose?.();
        } catch (error) {
          errors.push(error);
        }
      }
      instances.clear();
      if (errors.length) throw new AggregateError(errors, "BROTO: Capability disposal failed");
    }));
  }
  try {
    if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
    for (const capability of ordered) {
      const dependencies: Record<string, unknown> = Object.create(null);
      for (const dependency of capability.dependencies ?? []) {
        dependencies[dependency.id] = resolved[dependency.id];
      }
      const instance = await capability.create(Object.freeze(dependencies), controller.signal);
      instances.set(capability, instance);
      resolved[capability.id] = instance.api;
      if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
    }
    const context = Object.create(null) as CapabilityContext<C>;
    for (const [key, capability] of Object.entries(capabilities)) {
      const instance = instances.get(capability);
      if (!instance) throw new Error("BROTO E104: Missing capability instance: " + capability.id);
      Object.defineProperty(context, key, { value: instance.api, enumerable: true });
    }
    return { context: Object.freeze(context), signal: controller.signal, abort, dispose };
  } catch (error) {
    try {
      await dispose();
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "BROTO: Initialization and cleanup failed");
    }
    throw error;
  }
}
