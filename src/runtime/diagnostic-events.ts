export const RUNTIME_DIAGNOSTIC_EVENT = "rod-diagnostics:event";

export type RuntimeDiagnosticDetail = {
  readonly version: 1;
  readonly kind: "dom-miss" | "error";
  readonly script: string;
  readonly source: string;
  readonly operation?: "querySelector" | "querySelectorAll" | "closest";
  readonly selector?: string;
  readonly message?: string;
  readonly stack?: string;
  readonly count?: number;
  readonly time: string;
  readonly url: string;
};

function bounded(value: unknown, limit: number): string | undefined {
  if (value == null) return undefined;
  return String(value).slice(0, limit);
}

export function emitRuntimeDiagnostic(
  target: EventTarget,
  detail: Omit<RuntimeDiagnosticDetail, "version" | "time" | "url">,
  host: Window & typeof globalThis = window,
): void {
  try {
    target.dispatchEvent(
      new host.CustomEvent<RuntimeDiagnosticDetail>(RUNTIME_DIAGNOSTIC_EVENT, {
        detail: Object.freeze({
          version: 1,
          ...detail,
          selector: bounded(detail.selector, 2048),
          message: bounded(detail.message, 4000),
          stack: bounded(detail.stack, 12000),
          time: new Date().toISOString(),
          url: `${host.location?.origin || ""}${host.location?.pathname || ""}`,
        }),
      }),
    );
  } catch {
    // Diagnostics are best-effort and must never alter userscript behavior.
  }
}
