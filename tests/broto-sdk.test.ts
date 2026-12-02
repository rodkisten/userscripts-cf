import { describe, expect, it, vi } from "vitest";
import { Window as HappyWindow } from "happy-dom";
import { createElement } from "react";
import { createScriptSDK } from "@/runtime/broto/sdk.js";
import type { ScriptContext } from "@/core/runtime.js";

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

    try {
      const sdk = createScriptSDK(ctx);
      const stop = sdk.ui.mount(createElement("button"), { target: "#target" });
      expect(mountReact).not.toHaveBeenCalled();
      const target = win.document.createElement("section");
      target.id = "target";
      win.document.body.append(target);
      await win.happyDOM.waitUntilComplete();
      const host = target.querySelector("[data-broto-script]");
      expect(host).not.toBeNull();
      expect(mountReact).toHaveBeenCalledTimes(1);
      host?.remove();
      await win.happyDOM.waitUntilComplete();
      expect(target.querySelector("[data-broto-script]")).toBe(host);
      expect(mountReact).toHaveBeenCalledTimes(1);
      stop();
      stop();
      expect(unmount).toHaveBeenCalledTimes(1);
      expect(target.querySelector("[data-broto-script]")).toBeNull();
      abort.abort();
      for (const dispose of disposers) {
        dispose();
      }
      expect(() => sdk.ui.mount(createElement("button"))).toThrow("disposed");
    } finally {
      abort.abort();
      for (const dispose of disposers) {
        dispose();
      }
      await win.happyDOM.close();
      vi.unstubAllGlobals();
    }
  });
});
