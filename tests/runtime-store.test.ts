import { describe, expect, it } from "vitest";
import {
  createStoreFacade,
  createStoreSlice,
  getRuntimeStore,
  getRuntimeStoreRevision,
} from "@/runtime/broto/runtime-store.js";

function createScope(id = "userscript") {
  const controller = new AbortController();
  return { id, signal: controller.signal, controller };
}

describe("Broto runtime namespace stores", () => {
  it("reuses a named namespace within one script lifetime", () => {
    const scope = createScope();
    const first = getRuntimeStore(scope, "rodx");
    const second = getRuntimeStore(scope, "rodx");

    expect(second).toBe(first);
    expect(getRuntimeStore(scope, "instagram")).not.toBe(first);
  });

  it("isolates the same namespace between script instances", () => {
    const first = getRuntimeStore(createScope("first"), "shared");
    const second = getRuntimeStore(createScope("second"), "shared");

    expect(first).not.toBe(second);
  });

  it("creates a slice once and supports Broto draft updates", () => {
    const runtime = getRuntimeStore(createScope(), "rodx");
    const initial = { open: false, preferences: { density: 1 } };
    const slice = createStoreSlice(runtime, "deck", initial);

    expect(createStoreSlice(runtime, "deck", initial)).toBe(slice);
    slice.draft((draft) => {
      draft.open = true;
      draft.preferences.density = 0.8;
    });

    expect(slice.open()).toBe(true);
    expect(slice.preferences.density()).toBe(0.8);
    expect(getRuntimeStoreRevision(runtime)).toBe(2);
  });

  it("supports direct property reads and writes through a Broto facade", () => {
    const runtime = getRuntimeStore(createScope(), "rodx");
    const slice = createStoreSlice(runtime, "deck", {
      open: false,
      preferences: { density: 1 },
      searches: [],
    });
    const state = createStoreFacade(slice);

    state.open = true;
    state.preferences.density = 0.75;
    state.searches = ["from:rod"];

    expect(slice.open()).toBe(true);
    expect(slice.preferences.density()).toBe(0.75);
    expect(slice.searches()).toEqual(["from:rod"]);
  });

  it("serializes a live facade without violating immutable toJSON identity", () => {
    const runtime = getRuntimeStore(createScope(), "rodx");
    const slice = createStoreSlice(runtime, "capture", {
      enabled: true,
      filters: { methods: ["GET"], limit: 20 },
    });
    const state = createStoreFacade(slice);
    expect(Reflect.get(state, "toJSON")).toBe(slice.toJSON);
    expect(JSON.parse(JSON.stringify(state))).toEqual(slice.snapshot());
    state.filters.limit = 40;
    expect(JSON.parse(JSON.stringify(state.filters))).toEqual({ methods: ["GET"], limit: 40 });
  });

  it("releases the namespace registry when the script aborts", () => {
    const scope = createScope();
    getRuntimeStore(scope, "rodx");
    scope.controller.abort();

    expect(() => getRuntimeStore(scope, "rodx")).toThrow(/disposed userscript runtime/);
  });
});
