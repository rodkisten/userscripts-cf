import { describe, expect, it } from "vitest";
import type { ScriptContext } from "@/core/runtime.js";
import { bindRuntimeCallback, createScriptRuntimeScope } from "@/core/runtime-scope.js";
import { createStoreFacade, createStoreSlice, getRuntimeStore } from "@/runtime/broto/runtime-store.js";
import { getDeckState, initializeDeckState } from "@/userscripts/rodx-studio/state/deck.js";
import type { StudioRuntime } from "@/userscripts/rodx-studio/core/studio-runtime.js";

function createDeckHarness(id: string) {
  const abort = new AbortController();
  const context = {
    id,
    signal: abort.signal,
    services: {},
  } as ScriptContext;
  const scope = createScriptRuntimeScope(context);
  const runtimeStore = getRuntimeStore(context, "rodx-studio");

  scope.run(() => {
    context.services.rodx = {
      runtimeStore,
      slice(name: string, initial: Record<string, unknown>) {
        return createStoreFacade(createStoreSlice(runtimeStore, name, initial));
      },
    } as unknown as StudioRuntime;
  });

  return {
    context,
    abort,
    scope,
    initialize: () => scope.run(initializeDeckState),
    read: () => scope.run(getDeckState),
    dispose() {
      abort.abort();
      scope.dispose();
    },
  };
}

describe("RodX Deck Broto ownership", () => {
  it("fails loudly before Deck initialization instead of exposing stale state", () => {
    const runtime = createDeckHarness("rodx-uninitialized");
    try {
      expect(runtime.read).toThrow("RodX deck state has not been initialized");
    } finally {
      runtime.dispose();
    }
  });

  it("isolates Deck mutations, collections and preferences between owners", () => {
    const first = createDeckHarness("rodx-first");
    const second = createDeckHarness("rodx-second");
    try {
      first.initialize();
      second.initialize();
      const a = first.read();
      const b = second.read();

      expect(a).not.toBe(b);
      a.account = "first";
      a.searches = [{ id: "first", query: "from:first" }];
      a.visual.font = 19;
      expect(b.account).toBeNull();
      expect(b.searches).toEqual([]);
      expect(b.visual.font).toBe(15);

      b.account = "second";
      b.visual.font = 12;
      expect(a.account).toBe("first");
      expect(a.visual.font).toBe(19);

      first.initialize();
      expect(first.read().account).toBe("first");
    } finally {
      first.dispose();
      second.dispose();
    }
  });

  it("rejects access after disposal and keeps surviving owners intact", () => {
    const first = createDeckHarness("rodx-disposed");
    const second = createDeckHarness("rodx-surviving");
    try {
      first.initialize();
      second.initialize();
      first.read().account = "disposed";
      second.read().account = "surviving";
      first.dispose();
      expect(first.read).toThrow();
      expect(second.read().account).toBe("surviving");
    } finally {
      second.dispose();
    }
  });

  it("isolates deferred callbacks even after another owner is initialized", () => {
    const first = createDeckHarness("rodx-async-owner");
    const second = createDeckHarness("rodx-async-other");
    try {
      first.initialize();
      second.initialize();
      first.read().account = "async";
      second.read().account = "other";
      const callback = first.scope.run(() => bindRuntimeCallback(() => getDeckState().account));
      return Promise.resolve().then(() => {
        expect(callback()).toBe("async");
        expect(second.read().account).toBe("other");
      });
    } finally {
      // The promise continuation uses the captured owner; the synchronous
      // cleanup must not dispose it before the assertion runs.
    }
  });

  it("keeps the captured Deck owner for deferred callbacks", () => {
    const first = createDeckHarness("rodx-callback-first");
    const second = createDeckHarness("rodx-callback-second");
    try {
      first.initialize();
      second.initialize();
      first.read().account = "first";
      second.read().account = "second";

      const callback = first.scope.run(() =>
        bindRuntimeCallback(() => getDeckState().account, first.context),
      );
      expect(callback()).toBe("first");
      expect(second.read().account).toBe("second");
      first.dispose();
      expect(callback).toThrow("Cannot enter disposed owner");
    } finally {
      second.dispose();
    }
  });
});
