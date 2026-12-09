export const RUNTIME_DIAGNOSTIC_EVENT = "rod-diagnostics:event";

export type RuntimeDiagnosticDetail = {
  readonly version: 1;
  readonly kind: "dom-miss" | "error" | "warning" | "lifecycle";
  readonly script: string;
  readonly source: string;
  readonly operation?: "querySelector" | "querySelectorAll" | "closest" | "getElementById";
  readonly selector?: string;
  readonly message?: string;
  readonly stack?: string;
  readonly count?: number;
  readonly durationMs?: number;
  readonly time: string;
  readonly url: string;
};

export function readRuntimeDiagnostic(value: unknown): RuntimeDiagnosticDetail | null {
  if (!value || typeof value !== "object") return null;
  const detail = value as Record<string, unknown>;
  if (
    detail.version !== 1 ||
    (detail.kind !== "dom-miss" &&
      detail.kind !== "error" &&
      detail.kind !== "warning" &&
      detail.kind !== "lifecycle") ||
    typeof detail.script !== "string" ||
    detail.script.length > 200 ||
    typeof detail.source !== "string" ||
    detail.source.length > 200 ||
    typeof detail.time !== "string" ||
    detail.time.length > 64 ||
    typeof detail.url !== "string" ||
    detail.url.length > 2048
  ) {
    return null;
  }
  if (
    detail.selector !== undefined &&
    (typeof detail.selector !== "string" || detail.selector.length > 2048)
  ) {
    return null;
  }
  if (
    detail.operation !== undefined &&
    detail.operation !== "querySelector" &&
    detail.operation !== "querySelectorAll" &&
    detail.operation !== "closest" &&
    detail.operation !== "getElementById"
  ) {
    return null;
  }
  if (detail.message !== undefined && (typeof detail.message !== "string" || detail.message.length > 4000)) {
    return null;
  }
  if (detail.stack !== undefined && (typeof detail.stack !== "string" || detail.stack.length > 12000)) {
    return null;
  }
  if (detail.count !== undefined && (typeof detail.count !== "number" || !Number.isFinite(detail.count))) {
    return null;
  }
  if (detail.durationMs !== undefined && (typeof detail.durationMs !== "number" || !Number.isFinite(detail.durationMs) || detail.durationMs < 0)) return null;
  return detail as RuntimeDiagnosticDetail;
}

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
