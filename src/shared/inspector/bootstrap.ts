import { readRuntimeDiagnostic } from "../../runtime/diagnostic-events.js";

export type DiagnosticRecord = { diagnostic?: unknown; args?: unknown };
export function getInspectorDiagnostic(entry: DiagnosticRecord) {
  return readRuntimeDiagnostic(entry.diagnostic ?? (Array.isArray(entry.args) ? entry.args[0] : null));
}

export const BOOTSTRAP_STAGES = [
  "page.inject",
  "page.enter",
  "page.boot",
  "module.init",
  "ui.shadow",
  "react.host",
  "react.root",
  "react.portal",
  "react.commit",
  "module.ready",
] as const;

export function getBootstrapSteps(entries: readonly DiagnosticRecord[], script: string) {
  if (!script) return [];
  const ordered = entries
    .map(getInspectorDiagnostic)
    .filter((detail) => detail !== null && detail.script === script && detail.kind === "lifecycle")
    .filter((detail) => Number.isFinite(Date.parse(detail.time)))
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const start = ordered[0] ? Date.parse(ordered[0].time) : undefined;
  return BOOTSTRAP_STAGES.map((stage) => {
    const event = ordered.find((detail) => detail.source === stage);
    return {
      stage,
      observed: Boolean(event),
      elapsed: event && start !== undefined ? Date.parse(event.time) - start : undefined,
    };
  });
}
