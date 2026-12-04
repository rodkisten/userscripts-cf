import { expect, it } from "vitest";
import { defineCapability } from "../src/runtime/broto/capabilities/core.js";
import { defineScript, startScript } from "../src/runtime/broto/capabilities/manifest.js";

it("initializes only selected APIs and disposes setup before capabilities", async () => {
  const events: string[] = [];
  const storage = defineCapability({ id: "storage", create: () => ({ api: { get: () => 42 }, dispose: () => { events.push("storage"); } }) });
  const script = defineScript({ id: "pilot", matches: ["https://example.com/*"], capabilities: { storage }, setup(ctx) {
    expect(ctx.storage.get()).toBe(42);
    expect(ctx.id).toBe("pilot");
    expect(Object.keys(ctx).sort()).toEqual(["id", "signal", "storage"]);
    return () => { events.push("setup"); };
  } });
  const running = await startScript(script);
  await Promise.all([running.dispose(), running.dispose()]);
  expect(events).toEqual(["setup", "storage"]);
  expect(running.signal.aborted).toBe(true);
});

it("releases capabilities when setup fails", async () => {
  let disposed = false;
  const cap = defineCapability({ id: "cap", create: () => ({ api: true, dispose: () => { disposed = true; } }) });
  await expect(startScript(defineScript({ id: "pilot", matches: ["https://example.com/*"], capabilities: { cap }, setup() { throw new Error("setup failed"); } }))).rejects.toThrow("setup failed");
  expect(disposed).toBe(true);
});
