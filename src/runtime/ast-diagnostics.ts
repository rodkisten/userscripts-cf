import { emitRuntimeDiagnostic } from "./diagnostic-events.js";

// Never interfere with the original catch block, even for unusual thrown values.
export function reportCaught(error: unknown, script: string, source: string): void {
  try {
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;
    emitRuntimeDiagnostic(document, { kind: "error", script, source, message, stack });
  } catch {
    // Diagnostic failures must not change application control flow.
  }
}
