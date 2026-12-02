import { emitRuntimeDiagnostic } from "@/runtime/diagnostic-events.js";

type Group = {
  kind: "warning" | "error";
  count: number;
  sent: number;
  timer?: ReturnType<typeof setTimeout>;
  script: string;
  source: string;
  message: string;
  stack?: string;
};
const recent = new Map<string, Group>();
const INTERVAL = 5000;
const LIMIT = 256;

function publish(group: Group): void {
  if (group.sent === group.count) return;
  group.sent = group.count;
  emitRuntimeDiagnostic(document, {
    kind: group.kind,
    script: group.script,
    source: group.source,
    message: group.message,
    stack: group.stack,
    count: group.count,
  });
}

function schedule(key: string, group: Group): void {
  group.timer = setTimeout(() => {
    try {
      if (recent.get(key) !== group) return;
      group.timer = undefined;
      publish(group);
    } catch {
      // Diagnostics must never cause an asynchronous application error.
    }
  }, INTERVAL);
}

export function reportCaught(
  error: unknown,
  script: string,
  source: string,
  kind: "warning" | "error" = "warning",
): void {
  try {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 4000);
    const stack = error instanceof Error ? error.stack : undefined;
    const key = JSON.stringify([script, source, message, kind]);
    const previous = recent.get(key);
    if (previous) {
      previous.count++;
      if (previous.timer === undefined) {
        publish(previous);
        schedule(key, previous);
      }
      return;
    }
    if (recent.size >= LIMIT) {
      const oldest = recent.keys().next().value!;
      const group = recent.get(oldest)!;
      if (group.timer !== undefined) clearTimeout(group.timer);
      recent.delete(oldest);
      publish(group);
    }
    const group: Group = { kind, count: 1, sent: 0, script, source, message, stack };
    recent.set(key, group);
    publish(group);
    schedule(key, group);
  } catch {
    // Diagnostic failures must not change application control flow.
  }
}
