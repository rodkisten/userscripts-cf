import { describe, expect, it, vi } from "vitest";
import { FeatureRuntime } from "../src/runtime/broto/feature-runtime.js";
import { FeatureJournal } from "../src/runtime/broto/feature-diagnostics.js";
import { FeatureScheduler } from "../src/runtime/broto/feature-scheduler.js";
import { whenVisible } from "../src/runtime/broto/feature-visibility.js";
import { IncrementalElements, ElementIdentity } from "../src/runtime/broto/feature-dom.js";
import { resolveDependencies } from "../src/runtime/broto/feature-dependencies.js";
import { FeatureRegistry } from "@/runtime/broto/lifecycle.js";

function fakeWindow() {
  const target = new EventTarget();
  const location = { href: "https://example.test/home" };
  const navigate = (_state: unknown, _title: string, url?: string | URL | null) => {
    if (url != null) location.href = new URL(url, location.href).href;
  };
  const history = { pushState: navigate, replaceState: navigate };
  return Object.assign(target, { location, history }) as unknown as Window;
}

describe("integrated feature runtime", () => {
  it("shares dependencies across routes and restores history on disposal", async () => {
    vi.useFakeTimers();
    const win = fakeWindow();
    const original = win.history.pushState;
    const runtime = new FeatureRuntime(win, null);
    const order: string[] = [];
    try {
      runtime.register({ id: "service", scope: "global", priority: "on-demand", setup: () => {
        order.push("service");
        return () => { order.push("-service"); };
      } });
      for (const id of ["a", "b"]) runtime.register({
        id, scope: "route", dependencies: ["service"],
        match: (url) => url.pathname === "/home",
        setup: () => { order.push(id); return () => { order.push("-" + id); }; },
      });
      expect(order).toEqual([]);
      runtime.start();
      await vi.runAllTimersAsync();
      expect(order).toEqual(["service", "a", "b"]);
      win.history.pushState(null, "", "/home?q=1");
      await vi.runAllTimersAsync();
      expect(order).toEqual(["service", "a", "b"]);
      win.history.pushState(null, "", "/other");
      expect(order).toEqual(["service", "a", "b", "-b", "-a", "-service"]);
      runtime.dispose();
      expect(win.history.pushState).toBe(original);
    } finally { runtime.dispose(); vi.useRealTimers(); }
  });

  it("cancels queued route work and isolates a failed dependency", async () => {
    vi.useFakeTimers();
    const win = fakeWindow();
    const report = vi.fn();
    const runtime = new FeatureRuntime(win, null, report);
    const stale = vi.fn();
    const blocked = vi.fn();
    const independent = vi.fn();
    try {
      runtime.register({ id: "stale", scope: "route", match: (url) => url.pathname === "/home", setup: stale });
      runtime.register({ id: "broken", scope: "global", priority: "on-demand", setup: () => { throw new Error("broken"); } });
      runtime.register({ id: "blocked", scope: "route", dependencies: ["broken"], match: (url) => url.pathname === "/other", setup: blocked });
      runtime.register({ id: "independent", scope: "global", setup: independent });
      runtime.start();
      win.history.replaceState(null, "", "/other");
      await vi.runAllTimersAsync();
      expect(stale).not.toHaveBeenCalled();
      expect(blocked).not.toHaveBeenCalled();
      expect(independent).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalled();
    } finally { runtime.dispose(); vi.useRealTimers(); }
  });
});

describe("feature journal", () => {
  it("bounds history and isolates failing subscribers", () => {
    const journal = new FeatureJournal();
    const listener = vi.fn();
    journal.subscribe(() => { throw new Error("observer"); });
    const unsubscribe = journal.subscribe(listener);
    for (let i = 0; i < 300; i++) journal.record({ id: "feature", scope: "global", priority: "idle", phase: "ready", generation: i, time: i });
    expect(journal.snapshot()).toHaveLength(256);
    expect(journal.snapshot()[0]?.generation).toBe(44);
    expect(listener).toHaveBeenCalledTimes(300);
    unsubscribe();
  });
});

describe("feature scheduler", () => {
  it("preempts pending idle work and cancels disposed jobs", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const scheduler = new FeatureScheduler();
    const order: string[] = [];
    try {
      scheduler.enqueue("idle", "idle", () => order.push("idle"));
      scheduler.enqueue("critical", "critical", () => order.push("critical"));
      vi.advanceTimersByTime(0);
      expect(order).toEqual(["critical"]);
      vi.advanceTimersByTime(32);
      expect(order).toEqual(["critical", "idle"]);
      scheduler.enqueue("cancelled", "idle", () => order.push("cancelled"));
      scheduler.dispose();
      vi.runAllTimers();
      expect(order).toEqual(["critical", "idle"]);
    } finally {
      scheduler.dispose();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe("visibility fallback", () => {
  it("activates without IntersectionObserver", () => {
    const callback = vi.fn();
    vi.stubGlobal("IntersectionObserver", undefined);
    try {
      const cancel = whenVisible({} as Element, callback);
      expect(callback).toHaveBeenCalledTimes(1);
      cancel();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("incremental DOM cache", () => {
  it("retains one cached selection until invalidated", () => {
    const querySelectorAll = vi.fn(() => [{ isConnected: true }] as unknown as NodeListOf<Element>);
    const document = { querySelectorAll } as unknown as Document;
    const cache = new IncrementalElements(document);
    expect(cache.get("a", ".video").size).toBe(1);
    expect(cache.get("a", ".video").size).toBe(1);
    expect(querySelectorAll).toHaveBeenCalledTimes(1);
    cache.clear("a");
    cache.get("a", ".video");
    expect(querySelectorAll).toHaveBeenCalledTimes(2);
  });
});

describe("element identity", () => {
  it("preserves identity across moves and distinguishes separate elements", () => {
    const ids = new ElementIdentity();
    const first = {} as Element;
    const second = {} as Element;
    expect(ids.get(first)).toBe(ids.get(first));
    expect(ids.get(first)).not.toBe(ids.get(second));
  });
});

describe("dependency graph", () => {
  it("orders shared dependencies once and rejects cycles and missing nodes", () => {
    const nodes = [
      { id: "core", scope: "global", dependencies: [] },
      { id: "a", scope: "global", dependencies: ["core"] },
      { id: "b", scope: "global", dependencies: ["core"] },
      { id: "root", scope: "route", dependencies: ["a", "b"] },
    ];
    const map = new Map(nodes.map((node) => [node.id, node]));
    expect(resolveDependencies(nodes[3]!, map).map((node) => node.id)).toEqual(["core", "a", "b", "root"]);
    map.delete("core");
    expect(() => resolveDependencies(nodes[3]!, map)).toThrow("Missing");
    map.set("core", { id: "core", scope: "global", dependencies: ["a"] });
    expect(() => resolveDependencies(nodes[3]!, map)).toThrow("cycle");
  });
});

describe("FeatureRegistry", () => {
  it("registers lazily and activates only once", async () => {
    const registry = new FeatureRegistry();
    const cleanup = vi.fn();
    const setup = vi.fn(() => cleanup);
    registry.register({ id: "test", scope: "interaction", setup });
    expect(setup).not.toHaveBeenCalled();
    await Promise.all([registry.activate("test"), registry.activate("test")]);
    expect(setup).toHaveBeenCalledTimes(1);
    registry.deactivate("test");
    registry.deactivate("test");
    expect(cleanup).toHaveBeenCalledTimes(1);
    registry.dispose();
  });

  it("cleans stale asynchronous completions without touching the next activation", async () => {
    const registry = new FeatureRegistry();
    let finish!: (cleanup: () => void) => void;
    const late = vi.fn();
    const current = vi.fn();
    const setup = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void | (() => void)>((resolve) => {
            finish = resolve;
          }),
      )
      .mockImplementationOnce(() => current);
    registry.register({ id: "test", scope: "route", setup });
    const first = registry.activate("test");
    await Promise.resolve();
    registry.deactivate("test");
    await registry.activate("test");
    finish(late);
    await first;
    expect(late).toHaveBeenCalledTimes(1);
    expect(current).not.toHaveBeenCalled();
    expect(registry.state("test")).toBe("active");
    registry.dispose();
    expect(current).toHaveBeenCalledTimes(1);
  });
});
