import { startScript, type ScriptManifest } from "./manifest.js";
import type { CapabilityMap } from "./core.js";

// The generated IIFE owns the lifecycle, including asynchronous startup races.
// A persisted pagehide is a bfcache suspension, not a permanent teardown.
export function mountScript<C extends CapabilityMap>(manifest: ScriptManifest<C>, host: Window = window) {
  const controller = new AbortController();
  const stop = (event: Event) => { if (!(event as PageTransitionEvent).persisted) void dispose().catch(report); };
  const report = (error: unknown) => console.error("[Broto]", error);
  host.addEventListener("pagehide", stop);
  const started = startScript(manifest, controller.signal);
  let disposed: Promise<void> | undefined;
  function dispose(): Promise<void> {
    host.removeEventListener("pagehide", stop);
    controller.abort();
    return disposed ??= started.then(runtime => runtime.dispose(), error => {
      if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
    });
  }
  void started.catch(error => {
    host.removeEventListener("pagehide", stop);
    if (!(controller.signal.aborted && error instanceof DOMException && error.name === "AbortError")) report(error);
  });
  return { started, dispose };
}
