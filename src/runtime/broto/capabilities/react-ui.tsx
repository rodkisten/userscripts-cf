import { createPortal } from "react-dom";
import type { ReactElement } from "react";
import type { Root } from "react-dom/client";
import { createRuntimeRoot } from "@/core/react-root-owner.js";
import { defineCapability } from "./core.js";

const capability = defineCapability({
  id: "react-ui",
  create(_context, signal) {
    let root: Root | undefined;
    let host: HTMLDivElement | undefined;
    let nextId = 0;
    const portals = new Map<number, { component: ReactElement; target: HTMLElement }>();
    function render() {
      if (!root) {
        host = document.createElement("div");
        host.dataset.brotoReactHost = "";
        (document.body ?? document.documentElement).append(host);
        root = createRuntimeRoot(host);
      }
      if (host && !host.isConnected) (document.body ?? document.documentElement).append(host);
      root.render(<>{[...portals].map(([id, { component, target }]) => createPortal(component, target, String(id)))}</>);
    }
    function mountSharedReact(component: ReactElement, target: HTMLElement) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const id = ++nextId;
      portals.set(id, { component, target });
      render();
      let disposed = false;
      return {
        update(next: ReactElement) {
          if (!disposed && !signal.aborted) { portals.set(id, { component: next, target }); render(); }
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          portals.delete(id);
          if (!signal.aborted && root) render();
        },
      };
    }
    return { api: Object.freeze({
      mountSharedReact,
      mountReact(component: ReactElement, target?: HTMLElement) {
        if (!target) throw new Error("BROTO: Explicit React portal target required");
        return mountSharedReact(component, target).dispose;
      },
    }), dispose() {
      portals.clear();
      try { root?.unmount(); } finally { host?.remove(); root = undefined; host = undefined; }
    } };
  },
});
export function reactUi() { return capability; }
