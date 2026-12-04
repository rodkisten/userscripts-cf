import { initializeCapabilities, type CapabilityMap, type CapabilityContext } from "./core.js";

export type ScriptContext<C extends CapabilityMap> = {
  readonly id: string;
  readonly signal: AbortSignal;
} & CapabilityContext<C>;

export interface ScriptManifest<C extends CapabilityMap> {
  readonly id: string;
  readonly name?: string;
  readonly version?: string;
  readonly matches: readonly string[];
  readonly capabilities: C;
  setup(context: ScriptContext<C>): void | (() => void | Promise<void>) | Promise<void | (() => void | Promise<void>)>;
}

export function defineScript<const C extends CapabilityMap>(manifest: ScriptManifest<C>): ScriptManifest<C> {
  if (!/^[a-z][a-z0-9-]*$/.test(manifest.id)) throw new Error("BROTO E110: Invalid script ID");
  if (!manifest.matches.length) throw new Error("BROTO E111: Missing matches");
  for (const key of ["id", "signal"]) {
    if (Object.hasOwn(manifest.capabilities, key)) throw new Error("BROTO E112: Reserved context key " + key);
  }
  return manifest;
}

export async function startScript<C extends CapabilityMap>(manifest: ScriptManifest<C>) {
  defineScript(manifest);
  const runtime = await initializeCapabilities(manifest.capabilities);
  let cleanup: void | (() => void | Promise<void>);
  try {
    cleanup = await manifest.setup(Object.freeze({ ...runtime.context, id: manifest.id, signal: runtime.signal }) as ScriptContext<C>);
  } catch (error) {
    try { await runtime.dispose(); } catch (failure) { throw new AggregateError([error, failure], "BROTO: Setup and cleanup failed"); }
    throw error;
  }
  let disposal: Promise<void> | undefined;
  return {
    signal: runtime.signal,
    dispose() {
      return disposal ??= Promise.resolve().then(async () => {
        const errors: unknown[] = [];
        try { if (typeof cleanup === "function") await cleanup(); } catch (error) { errors.push(error); }
        try { await runtime.dispose(); } catch (error) { errors.push(error); }
        if (errors.length) throw new AggregateError(errors, "BROTO: Script disposal failed");
      });
    },
  };
}
