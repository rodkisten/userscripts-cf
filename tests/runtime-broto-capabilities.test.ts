import { describe, expect, it } from "vitest";
import {
  defineCapability,
  initializeCapabilities,
  resolveCapabilities,
  type Capability,
} from "../src/runtime/broto/capabilities/core.js";

describe("isolated capability core", () => {
  it("exposes only direct declared dependencies regardless of initialization order", async () => {
    const unrelated = defineCapability({ id: "unrelated", create: () => ({ api: 1 }) });
    const base = defineCapability({ id: "base", create: () => ({ api: 2 }) });
    const middle = defineCapability({
      id: "middle",
      dependencies: [base],
      create: (ctx) => ({ api: ctx.base }),
    });
    const leaf = defineCapability({
      id: "leaf",
      dependencies: [middle],
      create(ctx) {
        const typedMiddle: number = ctx.middle;
        expect(typedMiddle).toBe(2);
        expect(Object.keys(ctx)).toEqual(["middle"]);
        // @ts-expect-error undeclared transitive/unrelated capabilities are excluded from ctx
        expect(ctx.base).toBeUndefined();
        // @ts-expect-error undeclared transitive/unrelated capabilities are excluded from ctx
        expect(ctx.unrelated).toBeUndefined();
        expect(Object.isFrozen(ctx)).toBe(true);
        expect(Object.getPrototypeOf(ctx)).toBeNull();
        return { api: true };
      },
    });
    const runtime = await initializeCapabilities({ unrelated, leaf });
    expect(Object.keys(runtime.context)).toEqual(["unrelated", "leaf"]);
    await runtime.dispose();
  });
  it("deduplicates dependencies and disposes in reverse order", async () => {
    const events: string[] = [];
    const base = defineCapability({
      id: "base",
      create() {
        events.push("base");
        return {
          api: 42,
          dispose: () => {
            events.push("-base");
          },
        };
      },
    });
    const child = defineCapability({
      id: "child",
      dependencies: [base],
      create(ctx) {
        expect(ctx.base).toBe(42);
        events.push("child");
        return {
          api: "ok",
          dispose: () => {
            events.push("-child");
          },
        };
      },
    });
    const runtime = await initializeCapabilities({ child, base });
    expect(runtime.context.child).toBe("ok");
    expect(runtime.context.base).toBe(42);
    await Promise.all([runtime.dispose(), runtime.dispose()]);
    expect(runtime.signal.aborted).toBe(true);
    expect(events).toEqual(["base", "child", "-child", "-base"]);
  });
  it("rejects cycles and conflicting IDs", () => {
    const a: Capability = { id: "a", create: () => ({ api: null }) };
    const b: Capability = { id: "b", dependencies: [a], create: () => ({ api: null }) };
    Object.assign(a, { dependencies: [b] });
    expect(() => resolveCapabilities([a])).toThrow("E102");
    expect(() =>
      resolveCapabilities([
        { id: "x", create: () => ({ api: 1 }) },
        { id: "x", create: () => ({ api: 2 }) },
      ]),
    ).toThrow("E103");
  });
  it("cleans up partial initialization", async () => {
    let cleaned = false;
    const base = defineCapability({
      id: "base",
      create: () => ({
        api: true,
        dispose: () => {
          cleaned = true;
        },
      }),
    });
    const bad = defineCapability({
      id: "bad",
      dependencies: [base],
      create() {
        throw new Error("failure");
      },
    });
    await expect(initializeCapabilities({ bad })).rejects.toThrow("failure");
    expect(cleaned).toBe(true);
  });
  it("rejects __proto__ capability ids and keys", async () => {
    expect(() => resolveCapabilities([{ id: "__proto__", create: () => ({ api: 1 }) }])).toThrow("E101");
    const cap = defineCapability({ id: "ok", create: () => ({ api: 1 }) });
    const malicious = Object.defineProperty({}, "__proto__", { value: cap, enumerable: true });
    await expect(initializeCapabilities(malicious)).rejects.toThrow("E105");
  });
});
