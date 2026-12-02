import { describe, expect, it, vi } from "vitest";
import { Window as HappyWindow } from "happy-dom";
import { createInspectorTopLayer } from "@/userscripts/inspektor/top-layer.js";
import { FeatureRuntime } from "@/runtime/broto/feature-runtime.js";
import { FeatureJournal } from "@/runtime/broto/feature-diagnostics.js";
import { FeatureScheduler } from "@/runtime/broto/feature-scheduler.js";
import { whenVisible } from "@/runtime/broto/feature-visibility.js";
import { IncrementalElements, ElementIdentity } from "@/runtime/broto/feature-dom.js";
import { resolveDependencies } from "@/runtime/broto/feature-dependencies.js";
import { FeatureRegistry } from "@/runtime/broto/lifecycle.js";
import {
  mountInspectorBroto,
  type InspectorHostLifecycle,
  type InspectorPanelLifecycle,
} from "@/userscripts/inspektor/broto-runtime.js";

describe("DOM hardening with a real DOM", () => {
  it("only scans added subtrees and preserves a moved element", async () => {
    const win = new HappyWindow({ url: "https://example.test/home" });
    const doc = win.document as unknown as Document;
    const parent = doc.createElement("section");
    doc.body.append(parent);
    const cache = new IncrementalElements(doc);
    const scan = vi.spyOn(doc, "querySelectorAll");
    try {
      expect(cache.get("videos", "video").size).toBe(0);
      expect(scan).toHaveBeenCalledTimes(1);
      const video = doc.createElement("video");
      parent.append(video);
      cache.update(
        [{ id: "videos", selector: "video" }],
        [
          {
            type: "childList",
            target: parent,
            addedNodes: [video],
            removedNodes: [],
          } as unknown as MutationRecord,
        ],
      );
      expect(cache.get("videos", "video").has(video)).toBe(true);
      expect(scan).toHaveBeenCalledTimes(1);

      doc.body.append(video);
      cache.update([{ id: "videos", selector: "video" }], [
        { type: "childList", target: parent, addedNodes: [], removedNodes: [video] },
        { type: "childList", target: doc.body, addedNodes: [video], removedNodes: [] },
      ] as unknown as MutationRecord[]);
      expect(cache.get("videos", "video").has(video)).toBe(true);

      video.remove();
      cache.update(
        [{ id: "videos", selector: "video" }],
        [
          {
            type: "childList",
            target: doc.body,
            addedNodes: [],
            removedNodes: [video],
          } as unknown as MutationRecord,
        ],
      );
      expect(cache.get("videos", "video").size).toBe(0);
      expect(scan).toHaveBeenCalledTimes(1);
    } finally {
      scan.mockRestore();
      await win.happyDOM.close();
    }
  });

  it("avoids scanning an entire body when an unrelated attribute changes", async () => {
    const win = new HappyWindow();
    const doc = win.document as unknown as Document;
    doc.body.append(doc.createElement("video"));
    const cache = new IncrementalElements(doc);
    const scanBody = vi.spyOn(doc.body, "querySelectorAll");
    try {
      expect(cache.get("video", "video").size).toBe(1);
      doc.body.classList.add("unrelated");
      cache.update(
        [{ id: "video", selector: "video" }],
        [
          {
            type: "attributes",
            target: doc.body,
          } as unknown as MutationRecord,
        ],
      );
      expect(cache.get("video", "video").size).toBe(1);
      expect(scanBody).not.toHaveBeenCalled();
    } finally {
      scanBody.mockRestore();
      await win.happyDOM.close();
    }
  });

  it("recomputes descendants when an ancestor changes attributes", async () => {
    const win = new HappyWindow();
    const doc = win.document as unknown as Document;
    const parent = doc.createElement("div");
    const video = doc.createElement("video");
    parent.append(video);
    doc.body.append(parent);
    const cache = new IncrementalElements(doc);
    try {
      expect(cache.get("nested", ".active video").size).toBe(0);
      parent.classList.add("active");
      cache.update(
        [{ id: "nested", selector: ".active video" }],
        [
          {
            type: "attributes",
            target: parent,
          } as unknown as MutationRecord,
        ],
      );
      expect(cache.get("nested", ".active video").has(video)).toBe(true);
      parent.classList.remove("active");
      cache.update(
        [{ id: "nested", selector: ".active video" }],
        [
          {
            type: "attributes",
            target: parent,
          } as unknown as MutationRecord,
        ],
      );
      expect(cache.get("nested", ".active video").size).toBe(0);
    } finally {
      await win.happyDOM.close();
    }
  });

  it("mounts and disposes element features on real DOM mutations", async () => {
    const win = new HappyWindow({ url: "https://example.test/" });
    const runtime = new FeatureRuntime(win as unknown as Window, null);
    const setup = vi.fn(() => cleanup);
    const cleanup = vi.fn();
    const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 20));
    try {
      runtime.register({ id: "video", scope: "element", selector: "video", setup });
      runtime.start();
      const video = win.document.createElement("video");
      win.document.body.append(video);
      await tick();
      expect(setup).toHaveBeenCalledTimes(1);
      win.document.body.append(video);
      await tick();
      expect(setup).toHaveBeenCalledTimes(1);
      expect(cleanup).not.toHaveBeenCalled();
      video.remove();
      await tick();
      expect(cleanup).toHaveBeenCalledTimes(1);
    } finally {
      runtime.dispose();
      await win.happyDOM.close();
    }
  });

  it("restores an inspector host removed by the page and disconnects on disposal", async () => {
    const win = new HappyWindow();
    const doc = win.document as unknown as Document;
    const host = doc.createElement("div");
    const layer = createInspectorTopLayer(doc, host);
    const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 10));
    try {
      expect(host.parentElement).toBe(doc.documentElement);
      host.remove();
      await tick();
      expect(host.parentElement).toBe(doc.documentElement);
      expect(host.style.getPropertyValue("z-index")).toBe("2147483647");
      layer.dispose();
      host.remove();
      await tick();
      expect(host.isConnected).toBe(false);
    } finally {
      layer.dispose();
      await win.happyDOM.close();
    }
  });
});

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
      runtime.register({
        id: "service",
        scope: "global",
        priority: "on-demand",
        setup: () => {
          order.push("service");
          return () => {
            order.push("-service");
          };
        },
      });
      for (const id of ["a", "b"])
        runtime.register({
          id,
          scope: "route",
          dependencies: ["service"],
          match: (url) => url.pathname === "/home",
          setup: () => {
            order.push(id);
            return () => {
              order.push("-" + id);
            };
          },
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
    } finally {
      runtime.dispose();
      vi.useRealTimers();
    }
  });

  it("refreshes externally gated element features after suspension", async () => {
    const win = new HappyWindow({ url: "https://example.test/search?q=broto" });
    const runtime = new FeatureRuntime(win as unknown as Window, null);
    const setup = vi.fn(() => cleanup);
    const cleanup = vi.fn();
    let enabled = false;
    try {
      const article = win.document.createElement("article");
      win.document.body.append(article);
      runtime.register({
        id: "reader",
        scope: "element",
        selector: "article",
        match: () => enabled,
        setup,
      });
      runtime.start();
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
      expect(setup).not.toHaveBeenCalled();

      enabled = true;
      runtime.refresh();
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
      expect(setup).toHaveBeenCalledTimes(1);

      enabled = false;
      runtime.refresh();
      expect(cleanup).toHaveBeenCalledTimes(1);

      enabled = true;
      runtime.refresh();
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
      expect(setup).toHaveBeenCalledTimes(2);
    } finally {
      runtime.dispose();
      await win.happyDOM.close();
    }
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
      runtime.register({
        id: "stale",
        scope: "route",
        match: (url) => url.pathname === "/home",
        setup: stale,
      });
      runtime.register({
        id: "broken",
        scope: "global",
        priority: "on-demand",
        setup: () => {
          throw new Error("broken");
        },
      });
      runtime.register({
        id: "blocked",
        scope: "route",
        dependencies: ["broken"],
        match: (url) => url.pathname === "/other",
        setup: blocked,
      });
      runtime.register({ id: "independent", scope: "global", setup: independent });
      runtime.start();
      win.history.replaceState(null, "", "/other");
      await vi.runAllTimersAsync();
      expect(stale).not.toHaveBeenCalled();
      expect(blocked).not.toHaveBeenCalled();
      expect(independent).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalled();
    } finally {
      runtime.dispose();
      vi.useRealTimers();
    }
  });
});

describe("feature journal", () => {
  it("bounds history and isolates failing subscribers", () => {
    const journal = new FeatureJournal();
    const listener = vi.fn();
    journal.subscribe(() => {
      throw new Error("observer");
    });
    const unsubscribe = journal.subscribe(listener);
    for (let i = 0; i < 300; i++)
      journal.record({
        id: "feature",
        scope: "global",
        priority: "idle",
        phase: "ready",
        generation: i,
        time: i,
      });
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

describe("Inspektor on the Broto runtime", () => {
  it("owns capture and panel independently across SPA navigation", async () => {
    vi.useFakeTimers();
    const win = fakeWindow();
    const originalPush = win.history.pushState;
    const abort = new AbortController();
    const disposers: Array<() => void> = [];
    const target = new EventTarget();
    const onMessage = vi.fn();
    const events: string[] = [];
    let panel!: InspectorPanelLifecycle;
    const setup = vi.fn((ctx: InspectorHostLifecycle, lifecycle: InspectorPanelLifecycle) => {
      events.push("capture");
      panel = lifecycle;
      ctx.listen(target, "activity", onMessage);
      ctx.onDispose(() => events.push("dispose-capture"));
      lifecycle.setMount((feature) => {
        events.push("panel");
        feature.onDispose(() => events.push("dispose-panel"));
      });
    });
    const ctx: InspectorHostLifecycle = {
      signal: abort.signal,
      onDispose: (cleanup) => disposers.push(cleanup),
      listen: (node, type, callback, options) => node.addEventListener(type, callback, options),
    };
    const runtime = mountInspectorBroto(win, ctx, setup);
    try {
      await vi.runAllTimersAsync();
      expect(setup).toHaveBeenCalledTimes(1);
      target.dispatchEvent(new Event("activity"));
      expect(onMessage).toHaveBeenCalledTimes(1);
      expect(events).toEqual(["capture"]);

      panel.open();
      await vi.runAllTimersAsync();
      expect(events).toEqual(["capture", "panel"]);
      win.history.pushState(null, "", "/other");
      await vi.runAllTimersAsync();
      expect(setup).toHaveBeenCalledTimes(1);
      expect(events).toEqual(["capture", "panel"]);

      panel.close();
      expect(events).toEqual(["capture", "panel", "dispose-panel"]);
      panel.open();
      await vi.runAllTimersAsync();
      expect(events).toEqual(["capture", "panel", "dispose-panel", "panel"]);

      abort.abort();
      expect(events).toEqual([
        "capture",
        "panel",
        "dispose-panel",
        "panel",
        "dispose-panel",
        "dispose-capture",
      ]);
      expect(win.history.pushState).toBe(originalPush);
      target.dispatchEvent(new Event("activity"));
      expect(onMessage).toHaveBeenCalledTimes(1);
      panel.open();
      await vi.runAllTimersAsync();
      expect(events).toHaveLength(6);
    } finally {
      disposers.forEach((cleanup) => cleanup());
      runtime.dispose();
      vi.useRealTimers();
    }
  });

  it("does not mount a capture or panel after host disposal before startup", async () => {
    vi.useFakeTimers();
    const win = fakeWindow();
    const abort = new AbortController();
    const setup = vi.fn();
    const runtime = mountInspectorBroto(
      win,
      {
        signal: abort.signal,
        onDispose: () => {},
        listen: (node: EventTarget, type: string, callback: EventListener) =>
          node.addEventListener(type, callback),
      },
      setup,
    );
    try {
      abort.abort();
      await vi.runAllTimersAsync();
      expect(setup).not.toHaveBeenCalled();
    } finally {
      runtime.dispose();
      vi.useRealTimers();
    }
  });
});
