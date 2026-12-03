import { describe, expect, it, vi } from "vitest";
import { Window as HappyWindow } from "happy-dom";
import { createElement } from "react";
import { createScriptSDK } from "@/runtime/broto/sdk.js";
import type { ScriptContext } from "@/core/runtime.js";
import { createScriptRuntimeScope, useRuntime } from "@/core/runtime-scope.js";

describe("Broto SDK managed mounts", () => {
  it("recovers a removed host without remounting React and cleans up once", async () => {
    const win = new HappyWindow({ url: "https://example.test/" });
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", win.document);
    const abort = new AbortController();
    const disposers: (() => void)[] = [];
    const unmount = vi.fn();
    const mountReact = vi.fn(() => unmount);
    const ctx = {
      id: "demo",
      signal: abort.signal,
      ui: { mountReact },
      onDispose: (cleanup: () => void) => disposers.push(cleanup),
    } as unknown as ScriptContext;

    const scope = createScriptRuntimeScope(ctx);
    try {
      const sdk = createScriptSDK(ctx);
      const seen: string[] = [];
      sdk.watch(() => {
        seen.push(useRuntime().id);
      });
      const stop = sdk.ui.mount(createElement("button"), { target: "#target" });
      expect(mountReact).not.toHaveBeenCalled();
      const target = win.document.createElement("section");
      target.id = "target";
      win.document.body.append(target);
      await win.happyDOM.waitUntilComplete();
      const host = target.querySelector("[data-broto-script]");
      expect(host).not.toBeNull();
      expect(seen.length).toBeGreaterThan(1);
      expect(new Set(seen)).toEqual(new Set(["demo"]));
      expect(mountReact).toHaveBeenCalledTimes(1);
      host?.remove();
      await win.happyDOM.waitUntilComplete();
      expect(target.querySelector("[data-broto-script]")).toBe(host);
      expect(mountReact).toHaveBeenCalledTimes(1);
      stop.retry();
      expect(unmount).toHaveBeenCalledTimes(1);
      expect(mountReact).toHaveBeenCalledTimes(2);
      expect(target.querySelector("[data-broto-script]")).toBe(host);
      stop();
      stop();
      stop.retry();
      expect(unmount).toHaveBeenCalledTimes(2);
      expect(mountReact).toHaveBeenCalledTimes(2);
      expect(target.querySelector("[data-broto-script]")).toBeNull();
      abort.abort();
      for (const dispose of disposers) {
        dispose();
      }
      scope.dispose();
      expect(() => stop.retry()).not.toThrow();
      expect(mountReact).toHaveBeenCalledTimes(2);
      expect(() => sdk.ui.mount(createElement("button"))).toThrow("disposed");
    } finally {
      abort.abort();
      for (const dispose of disposers) {
        dispose();
      }
      scope.dispose();
      await win.happyDOM.close();
      vi.unstubAllGlobals();
    }
  });
});
