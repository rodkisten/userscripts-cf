import type { ScriptContext } from "@/core/runtime.js";
import {
  captureOwner,
  createOwnerScope,
  createRequiredContext,
  provideToOwner,
  requireContext,
  runWithCapturedOwner,
  type Owner,
} from "@/runtime/broto/public-api.js";
import { getRuntimeStore, type RuntimeStore } from "@/runtime/broto/runtime-store.js";

const ScriptRuntimeContext = createRequiredContext<ScriptContext>("UserscriptRuntime");
const ownersByContext = new WeakMap<object, Owner>();

export interface ScriptRuntimeScope {
  readonly owner: Owner;
  run<Value>(callback: () => Value): Value;
  dispose(): void;
}

/** Creates the Broto owner that carries one userscript's runtime context. */
export function createScriptRuntimeScope(context: ScriptContext): ScriptRuntimeScope {
  const scope = createOwnerScope({ name: `userscript:${context.id}` });
  provideToOwner(scope.owner, ScriptRuntimeContext, context);
  ownersByContext.set(context, scope.owner);
  return Object.freeze({
    owner: scope.owner,
    run: scope.run,
    dispose() {
      ownersByContext.delete(context);
      scope.dispose();
    },
  });
}

/** Reads the runtime owned by the active Broto scope. */
export function useRuntime(): ScriptContext;
export function useRuntime(namespace: string): RuntimeStore;
export function useRuntime(namespace?: string): ScriptContext | RuntimeStore {
  const context = requireContext(ScriptRuntimeContext);
  if (context.signal.aborted) throw new Error("ScriptContext has been disposed");
  return namespace ? getRuntimeStore(context, namespace) : context;
}

/** Captures the active owner so deferred work re-enters the same runtime scope. */
export function bindRuntimeCallback<Args extends unknown[], Value>(
  callback: (...args: Args) => Value,
  context?: ScriptContext,
): (...args: Args) => Value {
  const owner = (context && ownersByContext.get(context)) || captureOwner();
  if (!owner) throw new Error("bindRuntimeCallback() requires an active userscript runtime");
  return (...args: Args) => runWithCapturedOwner(owner, () => callback(...args));
}
