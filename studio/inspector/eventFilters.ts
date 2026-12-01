import { readRuntimeDiagnostic } from "@/runtime/diagnostic-events.js";

export type RuntimeEvent = {
  name?: string;
  namespace?: string;
  scope?: string;
  time?: string;
  transport?: string;
  listeners?: number;
  kind?: string;
  diagnostic?: unknown;
  args?: unknown[];
};

export function getEventDiagnostic(entry: RuntimeEvent) {
  return readRuntimeDiagnostic(entry.diagnostic ?? entry.args?.[0]);
}

export function filterEvents(
  entries: RuntimeEvent[],
  query: string,
  scope: string,
  namespace: string,
  category = "all",
  script = "all",
) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return entries.filter((entry) => {
    if (!entry) return false;
    const diagnostic = getEventDiagnostic(entry);
    return (
      (scope === "all" || entry.scope === scope) &&
      (namespace === "all" || entry.namespace === namespace) &&
      (category === "all" || (category === "event" ? !diagnostic : diagnostic?.kind === category)) &&
      (script === "all" || diagnostic?.script === script) &&
      terms.every((term) =>
        [
          entry.name,
          entry.namespace,
          entry.scope,
          entry.transport,
          diagnostic?.script,
          diagnostic?.source,
          diagnostic?.operation,
          diagnostic?.selector,
          diagnostic?.message,
          diagnostic?.stack,
          diagnostic?.url,
        ]
          .join(" ")
          .toLowerCase()
          .includes(term),
      )
    );
  });
}
