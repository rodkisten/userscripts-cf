import { describe, expect, it } from "vitest";
import { createGMBridge } from "@/runtime/gm-bridge.js";

describe("GM bridge proxy invariants", () => {
  it("returns the exact value for frozen non-configurable GM properties", () => {
    const register = () => 17;
    const gm: Record<string, unknown> = {};
    Object.defineProperty(gm, "registerMenuCommand", {
      value: register,
      writable: false,
      configurable: false,
      enumerable: true,
    });

    const host = {
      GM: gm,
      document: { dispatchEvent() {} },
      CustomEvent: class {
        constructor(
          public readonly type: string,
          public readonly init?: { detail?: unknown },
        ) {}
      },
    } as unknown as Window & typeof globalThis;

    const bridge = createGMBridge(host, "test");
    expect(bridge.modern.registerMenuCommand).toBe(register);
  });
});
