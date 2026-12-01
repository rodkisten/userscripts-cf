import { emitRuntimeDiagnostic } from "@/runtime/diagnostic-events.js";

type Operation = "querySelector" | "querySelectorAll" | "getElementById";
const misses = new Map<string, { at: number; count: number }>();

export function probeLocalDom<T>(
  run: () => T,
  operation: Operation,
  selector: string,
  script: string,
  source: string,
): T {
  let result: T;
  try {
    result = run();
  } catch (error) {
    // Diagnostics must never replace the original native exception.
    try {
      emitRuntimeDiagnostic(document, {
        kind: "error",
        script,
        source,
        operation,
        selector,
        message: String(error),
        stack: error instanceof Error ? error.stack : undefined,
      });
    } catch {}
    throw error;
  }

  // A failed diagnostic must not change a successful DOM operation.
  try {
    if (result === null || (operation === "querySelectorAll" && (result as NodeList).length === 0)) {
      const key = JSON.stringify([script, source, operation, selector]);
      const previous = misses.get(key);
      const now = Date.now();
      const count = (previous?.count ?? 0) + 1;
      if (previous && now - previous.at < 5000) previous.count = count;
      else {
        misses.set(key, { at: now, count });
        if (misses.size > 256) misses.delete(misses.keys().next().value!);
        emitRuntimeDiagnostic(document, { kind: "dom-miss", script, source, operation, selector, count });
      }
    }
  } catch {}
  return result;
}
