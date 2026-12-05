import { startScript, type ScriptManifest } from "@/runtime/broto/capabilities/manifest.js";
import type { CapabilityMap } from "@/runtime/broto/capabilities/core.js";
import { emitRuntimeDiagnostic } from "@/runtime/diagnostic-events.js";

// The generated IIFE owns the lifecycle, including asynchronous startup races.
// A persisted pagehide is a bfcache suspension, not a permanent teardown.
export function mountScript<C extends CapabilityMap>(manifest: ScriptManifest<C>, host: Window = window) {
  const controller = new AbortController();
  const stop = (event: Event) => { if (!(event as PageTransitionEvent).persisted) void dispose().catch(report); };
  const diagnostic = (source: string, message: string, error?: unknown) => {
    if (!host.document) return;
    emitRuntimeDiagnostic(
      host.document,
      {
        kind: error === undefined ? "lifecycle" : "error",
        script: manifest.id,
        source,
        message,
        stack: error instanceof Error ? error.stack : undefined,
      },
      host as Window & typeof globalThis,
    );
  };
  const report = (error: unknown) => {
    console.error("[Broto]", manifest.id, error);
    diagnostic("broto.startup", String(error), error);
  };
  host.addEventListener("pagehide", stop);
  const started = (async () => {
    // At document-start Safari may not have created the root element yet.
    if (host.document && !host.document.documentElement) {
      await new Promise<void>((resolve, reject) => {
        const signal = controller.signal;
        const cleanup = () => {
          observer.disconnect();
          signal.removeEventListener("abort", abort);
        };
        const abort = () => {
          cleanup();
          reject(new DOMException("Aborted", "AbortError"));
        };
        const observer = new (host as Window & typeof globalThis).MutationObserver(() => {
          if (host.document.documentElement) {
            cleanup();
            resolve();
          }
        });
        observer.observe(host.document, { childList: true });
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
        else if (host.document.documentElement) {
          cleanup();
          resolve();
        }
      });
    }
    diagnostic("broto.starting", "Initializing capabilities");
    const runtime = await startScript(manifest, controller.signal);
    diagnostic("broto.ready", "Script setup completed");
    return runtime;
  })();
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
