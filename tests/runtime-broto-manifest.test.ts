import { expect, it } from "vitest";
import { defineCapability } from "../src/runtime/broto/capabilities/core.js";
import { defineScript, startScript } from "../src/runtime/broto/capabilities/manifest.js";

it("initializes only selected APIs, aborts before setup cleanup, and uses a null-prototype context", async () => {
  const events: string[] = [];
  const storage = defineCapability({
    id: "storage",
    create: () => ({
      api: { get: () => 42 },
      dispose: () => {
        events.push("storage");
      },
    }),
  });
  const script = defineScript({
    id: "pilot",
    matches: ["https://example.com/*"],
    capabilities: { storage },
    setup(ctx) {
      expect(ctx.storage.get()).toBe(42);
      expect(ctx.id).toBe("pilot");
      // @ts-expect-error undeclared capabilities must not exist on ScriptContext
      expect(ctx.missing).toBeUndefined();
      expect(Object.getPrototypeOf(ctx)).toBeNull();
      expect(Object.isFrozen(ctx)).toBe(true);
      expect(Object.keys(ctx).sort()).toEqual(["id", "signal", "storage"]);
      ctx.signal.addEventListener("abort", () => {
        events.push("abort");
      });
      return () => {
        expect(ctx.signal.aborted).toBe(true);
        events.push("setup");
      };
    },
  });
  const running = await startScript(script);
  await Promise.all([running.dispose(), running.dispose()]);
  expect(events).toEqual(["abort", "setup", "storage"]);
  expect(running.signal.aborted).toBe(true);
});

it("releases capabilities when setup fails", async () => {
  let disposed = false;
  const cap = defineCapability({
    id: "cap",
    create: () => ({
      api: true,
      dispose: () => {
        disposed = true;
      },
    }),
  });
  await expect(
    startScript(
      defineScript({
        id: "pilot",
        matches: ["https://example.com/*"],
        capabilities: { cap },
        setup() {
          throw new Error("setup failed");
        },
      }),
    ),
  ).rejects.toThrow("setup failed");
  expect(disposed).toBe(true);
});

it("rejects invalid match patterns and reserved __proto__ capability key", () => {
  const cap = defineCapability({ id: "cap", create: () => ({ api: true }) });
  for (const matches of [[], [""], ["*"], ["javascript:alert(1)"]]) {
    expect(() => defineScript({ id: "pilot", matches, capabilities: { cap }, setup() {} })).toThrow("E111");
  }
  const capabilities = Object.defineProperty({}, "__proto__", { value: cap, enumerable: true });
  expect(() =>
    defineScript({ id: "pilot", matches: ["https://example.com/*"], capabilities, setup() {} }),
  ).toThrow("E112");
});
