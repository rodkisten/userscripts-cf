import { emitRuntimeDiagnostic } from "./diagnostic-events.js";

const recent = new Map<string, { at: number; count: number }>();
const INTERVAL = 5000;
const LIMIT = 256;

// Never interfere with the original catch block, even for unusual thrown values.
export function reportCaught(error: unknown, script: string, source: string): void {
  try {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 4000);
    const stack = error instanceof Error ? error.stack : undefined;
    const key = JSON.stringify([script, source, message]);
    const now = Date.now();
    const previous = recent.get(key);
    const count = (previous?.count ?? 0) + 1;
    if (previous && now - previous.at < INTERVAL) {
      previous.count = count;
      return;
    }
    recent.delete(key);
    recent.set(key, { at: now, count });
    if (recent.size > LIMIT) recent.delete(recent.keys().next().value!);
    emitRuntimeDiagnostic(document, { kind: "error", script, source, message, stack, count });
  } catch {
    // Diagnostic failures must not change application control flow.
  }
}
