export interface CapabilityInstance<T> {
  api: T;
  dispose?: () => void | Promise<void>;
}

export interface Capability<T = unknown> {
  readonly id: string;
  readonly dependencies?: readonly Capability[];
  create(context: Readonly<Record<string, unknown>>, signal: AbortSignal): CapabilityInstance<T> | Promise<CapabilityInstance<T>>;
}

export type CapabilityMap = Readonly<Record<string, Capability>>;
export type CapabilityContext<C extends CapabilityMap> = {
  readonly [K in keyof C]: C[K] extends Capability<infer T> ? T : never;
};

export function defineCapability<T>(capability: Capability<T>): Capability<T> {
  return capability;
}

export function resolveCapabilities(capabilities: readonly Capability[]): Capability[] {
  const ordered: Capability[] = [];
  const seen = new Map<string, Capability>();
  const active = new Set<string>();
  function visit(capability: Capability, chain: string[]) {
    if (!capability.id) throw new Error("BROTO E101: Empty capability ID");
    if (active.has(capability.id)) throw new Error("BROTO E102: Cycle: " + [...chain, capability.id].join(" -> "));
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

export async function initializeCapabilities<C extends CapabilityMap>(capabilities: C) {
  const ordered = resolveCapabilities(Object.values(capabilities));
  const controller = new AbortController();
  const instances = new Map<Capability, CapabilityInstance<unknown>>();
  const resolved: Record<string, unknown> = Object.create(null);
  let disposal: Promise<void> | undefined;
  function dispose(): Promise<void> {
    return disposal ??= Promise.resolve().then(async () => {
      controller.abort();
      const errors: unknown[] = [];
      for (const instance of [...instances.values()].reverse()) {
        try { await instance.dispose?.(); } catch (error) { errors.push(error); }
      }
      instances.clear();
      if (errors.length) throw new AggregateError(errors, "BROTO: Capability disposal failed");
    });
  }
  try {
    for (const capability of ordered) {
      const dependencies: Record<string, unknown> = Object.create(null);
      for (const dependency of capability.dependencies ?? []) {
        dependencies[dependency.id] = resolved[dependency.id];
      }
      const instance = await capability.create(Object.freeze(dependencies), controller.signal);
      instances.set(capability, instance);
      resolved[capability.id] = instance.api;
    }
    const context = Object.create(null) as CapabilityContext<C>;
    for (const [key, capability] of Object.entries(capabilities)) {
      Object.defineProperty(context, key, { value: instances.get(capability)!.api, enumerable: true });
    }
    return { context: Object.freeze(context), signal: controller.signal, dispose };
  } catch (error) {
    try { await dispose(); } catch (cleanup) { throw new AggregateError([error, cleanup], "BROTO: Initialization and cleanup failed"); }
    throw error;
  }
}
