import type { DockModule, DockScript } from "@/runtime/react-ui/rod-dock.js";

/** The DOM marker is visible even when userscript globals are isolated. */
export function findDockHost(document: Document, owned?: HTMLElement): HTMLElement | null {
  if (owned?.isConnected) return owned;
  const existing = document.querySelector<HTMLElement>("[data-rod-dock]");
  return existing?.isConnected ? existing : null;
}

/** A non-owning participant can contribute actions and operate the existing Dock. */
export function createDockClient(document: Document, host: HTMLElement) {
  return {
    host,
    setModules(next: DockModule[]) {
      for (const module of next) {
        document.dispatchEvent(
          new CustomEvent("rod-dock:registry", { detail: { type: "register", module } }),
        );
      }
    },
    // The owner already receives the complete build catalog, not just its own target.
    setScripts(_next: DockScript[]) {},
    open() {
      host.dispatchEvent(new Event("rod-dock:open"));
    },
    close() {
      host.dispatchEvent(new Event("rod-dock:close"));
    },
    ensure() {
      host.dispatchEvent(new Event("rod-dock:ensure"));
    },
    dispose() {
      // Only the runtime that mounted the Dock can release the shared React portal.
    },
  };
}

/** Keep registrations alive independently of the visual Dock. */
export function ensureDockRegistry(document: Document): Map<string, DockModule> {
  const key = Symbol.for("rodkisten.userscripts.dock.registry.v1");
  const target = document as unknown as Record<symbol, unknown>;
  const existing = target[key];
  if (existing instanceof Map) return existing as Map<string, DockModule>;
  const modules = new Map<string, DockModule>();
  const onRegistration = (event: Event) => {
    const detail = (event as CustomEvent<{ type: string; module?: DockModule; id?: string }>).detail;
    if (detail?.type === "register" && detail.module) modules.set(detail.module.id, detail.module);
    if (detail?.type === "unregister" && detail.id && (!detail.module || modules.get(detail.id) === detail.module)) modules.delete(detail.id);
  };
  Object.defineProperty(document, key, { value: modules, configurable: true });
  document.addEventListener("rod-dock:registry", onRegistration);
  return modules;
}

export function collectDockModules(document: Document): () => DockModule[] {
  const modules = ensureDockRegistry(document);
  return () => [...modules.values()];
}
