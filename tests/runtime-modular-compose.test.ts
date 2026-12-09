import { describe, expect, it } from "vitest";
import { composeRuntime } from "../src/runtime/modular/compose";

describe("modular runtime cleanup", () => {
  it("runs every cleanup even when one throws synchronously", async () => {
    const calls: string[] = [];
    const runtime = composeRuntime({}, {
      first: { key: "first", create: () => 1, dispose: () => { calls.push("first"); } },
      second: { key: "second", create: () => 2, dispose: () => { calls.push("second"); throw new Error("cleanup"); } },
    });
    await expect(runtime.dispose()).rejects.toThrow("Runtime disposal failed");
    expect(calls).toEqual(["second", "first"]);
    await runtime.dispose();
    expect(calls).toHaveLength(2);
  });

  it("preserves the factory error and rolls back all created features", async () => {
    const calls: string[] = [];
    expect(() => composeRuntime({}, {
      first: { key: "first", create: () => 1, dispose: () => { calls.push("first"); } },
      second: { key: "second", create: () => 2, dispose: () => { calls.push("second"); throw new Error("cleanup"); } },
      third: { key: "third", create: () => { throw new Error("factory"); } },
    })).toThrow("factory");
    await Promise.resolve();
    expect(calls).toEqual(["second", "first"]);
  });
});
