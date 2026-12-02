import type { DiagnosticRecord } from "@/runtime/diagnostics.js";
import type { RuntimeDiagnosticDetail } from "@/runtime/diagnostic-events.js";

export type DiagnosticEntry = {
  id: string;
  kind: string;
  script: string;
  source: string;
  message: string;
  stack?: string;
  url?: string;
  time: string;
  count: number;
  request?: unknown;
  response?: unknown;
};

function identity(entry: Omit<DiagnosticEntry, "id">): string {
  return [entry.kind, entry.script, entry.source, entry.message, entry.stack ?? ""].join("\u001f");
}

function merge(entries: Array<Omit<DiagnosticEntry, "id">>): DiagnosticEntry[] {
  const grouped = new Map<string, DiagnosticEntry>();
  for (const entry of entries) {
    const key = identity(entry);
    const previous = grouped.get(key);
    if (!previous) {
      grouped.set(key, { ...entry, id: key });
      continue;
    }

    if (entry.time > previous.time) {
      previous.time = entry.time;
      previous.url = entry.url ?? previous.url;
    }
    // Persistent and live journals can describe the same cumulative occurrence.
    // Taking the maximum avoids double-counting the same error across both sources.
    previous.count = Math.max(previous.count, entry.count);
    previous.request ??= entry.request;
    previous.response ??= entry.response;
  }
  return [...grouped.values()].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 250);
}

export function buildDiagnosticEntries(
  records: readonly DiagnosticRecord[],
  live: readonly RuntimeDiagnosticDetail[],
): DiagnosticEntry[] {
  const persisted = records.map<Omit<DiagnosticEntry, "id">>((item) => ({
    kind: "error",
    script: item.script,
    source: item.source,
    message: item.message,
    stack: item.stack,
    url: item.url,
    time: item.lastSeen,
    count: item.count,
    request: item.request,
    response: item.response,
  }));
  const current = live.map<Omit<DiagnosticEntry, "id">>((item) => ({
    kind: item.kind,
    script: item.script,
    source: item.source,
    message: item.message ?? item.source,
    stack: item.stack,
    url: item.url,
    time: item.time,
    count: item.count ?? 1,
  }));
  return merge([...current, ...persisted]);
}
