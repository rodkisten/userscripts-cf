import { describe, expect, it } from "vitest";
import type { ScriptContext } from "@/core/runtime.js";
import { bindRuntimeCallback, createScriptRuntimeScope, useRuntime } from "@/core/runtime-scope.js";

function context(id: string): { context: ScriptContext; abort: AbortController } {
  const abort = new AbortController();
  return {
    context: { id, signal: abort.signal, services: {} } as ScriptContext,
    abort,
  };
}

describe("userscript Broto runtime scope", () => {
  it("resolves services and named stores from the owning scope", () => {
    const first = context("first");
    const second = context("second");
    const firstScope = createScriptRuntimeScope(first.context);
    const secondScope = createScriptRuntimeScope(second.context);

    firstScope.run(() => {
      useRuntime().services.value = "a";
      useRuntime("shared").patch({ count: 1 });
    });
    secondScope.run(() => {
      useRuntime().services.value = "b";
      useRuntime("shared").patch({ count: 2 });
    });

    expect(firstScope.run(() => useRuntime().services.value)).toBe("a");
    expect(secondScope.run(() => useRuntime().services.value)).toBe("b");
    expect(firstScope.run(() => useRuntime("shared").select("count"))).toBe(1);
    expect(secondScope.run(() => useRuntime("shared").select("count"))).toBe(2);

    firstScope.dispose();
    secondScope.dispose();
  });

  it("re-enters the captured owner for deferred callbacks", () => {
    const current = context("deferred");
    const scope = createScriptRuntimeScope(current.context);
    const callback = scope.run(() => bindRuntimeCallback(() => useRuntime().id));

    expect(callback()).toBe("deferred");
    scope.dispose();
    expect(() => callback()).toThrow("Cannot enter disposed owner");
  });

  it("rejects ambient reads without an active owner", () => {
    expect(() => useRuntime()).toThrow('Missing provider for required context "UserscriptRuntime"');
  });
});
