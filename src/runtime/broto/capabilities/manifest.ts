import { initializeCapabilities, type CapabilityMap, type CapabilityContext } from "./core.js";

const MATCH_PATTERN_RE = /^(?:\*|https?):\/\/[^\s/]+\/\S*$/;

export type ScriptContext<C extends CapabilityMap> = {
  readonly id: string;
  readonly signal: AbortSignal;
} & CapabilityContext<C>;

export interface ScriptManifest<C extends CapabilityMap> {
  readonly id: string;
  readonly name?: string;
  readonly version?: string;
  readonly namespace?: string;
  readonly runAt?: "document-start" | "document-end" | "document-idle";
  readonly exclude?: readonly string[];
  readonly requires?: readonly string[];
  readonly matches: readonly string[];
  readonly capabilities: C;
  setup(
    context: ScriptContext<NoInfer<C>>,
  ): void | (() => void | Promise<void>) | Promise<void | (() => void | Promise<void>)>;
}

export function defineScript<const C extends CapabilityMap>(manifest: ScriptManifest<C>): ScriptManifest<C> {
  if (!/^[a-z][a-z0-9-]*$/.test(manifest.id)) throw new Error("BROTO E110: Invalid script ID");
  if (
    !Array.isArray(manifest.matches) ||
    !manifest.matches.length ||
    manifest.matches.some((pattern) => typeof pattern !== "string" || !MATCH_PATTERN_RE.test(pattern))
  ) {
    throw new Error("BROTO E111: Invalid matches");
  }
  for (const key of ["id", "signal", "__proto__"]) {
    if (Object.hasOwn(manifest.capabilities, key)) throw new Error("BROTO E112: Reserved context key " + key);
  }
  return manifest;
}

export async function startScript<C extends CapabilityMap>(manifest: ScriptManifest<C>, lifetime?: AbortSignal) {
  defineScript(manifest);
  const runtime = await initializeCapabilities(manifest.capabilities, lifetime);
  const context = Object.create(null) as Record<string, unknown>;
  Object.defineProperties(context, Object.getOwnPropertyDescriptors(runtime.context));
  Object.defineProperty(context, "id", { value: manifest.id, enumerable: true });
  Object.defineProperty(context, "signal", { value: runtime.signal, enumerable: true });

  let cleanup: void | (() => void | Promise<void>);
  try {
    cleanup = await manifest.setup(Object.freeze(context) as ScriptContext<C>);
  } catch (error) {
    try {
      await runtime.dispose();
    } catch (failure) {
      throw new AggregateError([error, failure], "BROTO: Setup and cleanup failed");
    }
    throw error;
  }
  let disposal: Promise<void> | undefined;
  return {
    signal: runtime.signal,
    dispose() {
      return (disposal ??= Promise.resolve().then(async () => {
        runtime.abort();
        const errors: unknown[] = [];
        try {
          if (typeof cleanup === "function") await cleanup();
        } catch (error) {
          errors.push(error);
        }
        try {
          await runtime.dispose();
        } catch (error) {
          errors.push(error);
        }
        if (errors.length) throw new AggregateError(errors, "BROTO: Script disposal failed");
      }));
    },
  };
}
