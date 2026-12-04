import { describe, expect, it, vi } from "vitest";
import { Window } from "happy-dom";
import { dockWorld } from "../build/dock-world.mjs";
import { collectDockModules, createDockClient, findDockHost } from "../src/runtime/dock-host.js";

describe("Dock runtime ownership", () => {
  it("selects exactly one execution world for individual and mixed targets", () => {
    expect(dockWorld([{ world: "page" }])).toBe("page");
    expect(dockWorld([{}])).toBe("page");
    expect(dockWorld([{ world: "sandbox" }])).toBe("sandbox");
    expect(dockWorld([{ world: "page" }, { world: "sandbox" }])).toBe("sandbox");
    expect(dockWorld([])).toBeNull();
  });

  it("reuses a connected host across isolated execution worlds", () => {
    const window = new Window();
    const document = window.document as unknown as Document;
    const host = document.createElement("div");
    host.dataset.rodDock = "";
    expect(findDockHost(document, host)).toBeNull();
    document.documentElement.append(host);
    expect(findDockHost(document, host)).toBe(host);
    expect(findDockHost(document)).toBe(host);
    host.remove();
    expect(findDockHost(document, host)).toBeNull();
  });

  it("retains synchronous registrations until the Dock mount", () => {
    const document = new EventTarget() as unknown as Document;
    const finish = collectDockModules(document);
    const module = { id: "clipboard", name: "Clipboard", actions: [] };
    document.dispatchEvent(new CustomEvent("rod-dock:registry", { detail: { type: "register", module } }));
    const removed = { id: "removed", name: "Removed", actions: [] };
    document.dispatchEvent(
      new CustomEvent("rod-dock:registry", { detail: { type: "register", module: removed } }),
    );
    document.dispatchEvent(
      new CustomEvent("rod-dock:registry", { detail: { type: "unregister", id: removed.id } }),
    );
    expect(finish()).toEqual([module]);
  });

  it("keeps joining runtimes from replacing the owner's actions or removing the host", () => {
    const window = new Window();
    const document = window.document as unknown as Document;
    const host = document.createElement("div");
    host.dataset.rodDock = "";
    document.documentElement.append(host);
    const registrations: string[] = [];
    document.addEventListener("rod-dock:registry", (event) => {
      registrations.push((event as CustomEvent).detail.module.id);
    });
    vi.stubGlobal("CustomEvent", window.CustomEvent);
    vi.stubGlobal("Event", window.Event);
    try {
      const client = createDockClient(document, host);
      client.setModules([{ id: "second", name: "Second", actions: [] }]);
      client.setModules([]);
      client.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(registrations).toEqual(["second"]);
    expect(host.isConnected).toBe(true);
    expect(document.querySelectorAll("[data-rod-dock]")).toHaveLength(1);
  });
});
