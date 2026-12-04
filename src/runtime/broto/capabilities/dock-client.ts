import { defineCapability } from "./core.js";

export interface DockAction { id: string; label: string; run(): void }
export interface DockClientOptions { id: string; name: string }

// Compatible with the existing document-level Dock registration protocol.
// No host, React, editor, or privileged API is imported by this client.
export function dockClient(options: DockClientOptions) {
  if (!/^[a-z][a-z0-9-]*$/.test(options?.id) || typeof options.name !== "string" || !options.name.trim()) {
    throw new TypeError("BROTO: Invalid Dock module");
  }
  return defineCapability({
    id: "dock-client",
    create(_context, signal) {
      let actions: DockAction[] = [];
      let registered = false;
      function publish() {
        if (signal.aborted || !registered) return;
        document.dispatchEvent(new CustomEvent("rod-dock:registry", {
          detail: { type: "register", module: { id: options.id, name: options.name, actions } },
        }));
      }
      document.addEventListener("rod-dock:ready", publish);
      return { api: Object.freeze({
        register(next: readonly DockAction[]) {
          if (signal.aborted) throw new DOMException("Aborted", "AbortError");
          const ids = new Set<string>();
          actions = next.map(action => {
            if (!action.id || ids.has(action.id) || typeof action.label !== "string" || typeof action.run !== "function") {
              throw new TypeError("BROTO: Invalid Dock action");
            }
            ids.add(action.id);
            return { id: action.id, label: action.label, run: () => { if (!signal.aborted) action.run(); } };
          });
          registered = true;
          publish();
        },
        available: () => !!document.querySelector("[data-rod-dock]"),
      }), dispose() {
        document.removeEventListener("rod-dock:ready", publish);
        if (registered) document.dispatchEvent(new CustomEvent("rod-dock:registry", { detail: { type: "unregister", id: options.id } }));
        actions = [];
        registered = false;
      } };
    },
  });
}
