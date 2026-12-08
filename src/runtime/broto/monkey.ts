/** Script-local DOM diagnostics. Never patches browser objects or prototypes. */
export type DomQueryMethod = "querySelector" | "querySelectorAll" | "closest" | "getElementById" | "getElementsByClassName" | "getElementsByTagName" | "getElementsByName";

export interface DomQueryDiagnostic {
  readonly scope: string;
  readonly method: DomQueryMethod;
  readonly selector: string;
  readonly status: "missing" | "invalid" | "recovered";
  readonly occurrences: number;
  readonly timestamp: number;
}

type Listener = (event: DomQueryDiagnostic) => void;
const listeners = new Set<Listener>();
const journal = new Map<string, DomQueryDiagnostic>();
const lastEmitted = new Map<string, number>();
let recent: number[] = [];
let reporting = false;

function safeReport(scope: string, method: DomQueryMethod, selector: string, status: DomQueryDiagnostic["status"]): void {
  if (reporting) return;
  reporting = true;
  try { report(scope, method, selector, status); } catch { /* Observability must not affect execution. */ } finally { reporting = false; }
}

export function subscribeDomQueries(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function inspectDomQueries(): readonly DomQueryDiagnostic[] {
  return [...journal.values()];
}

function report(scope: string, method: DomQueryMethod, selector: string, status: DomQueryDiagnostic["status"]): void {
  if (selector.startsWith("[data-optional")) return;
  const key = JSON.stringify([scope, method, selector]);
  const previous = journal.get(key);
  if (status === "recovered" && (!previous || previous.status === "recovered")) return;
  const timestamp = Date.now();
  const event = Object.freeze({ scope, method, selector, status, timestamp, occurrences: status === "recovered" ? previous?.occurrences ?? 0 : (previous?.occurrences ?? 0) + 1 });
  journal.delete(key);
  journal.set(key, event);
  if (journal.size > 256) {
    const oldest = journal.keys().next().value;
    if (oldest !== undefined) {
      journal.delete(oldest);
      lastEmitted.delete(oldest);
    }
  }
  recent = recent.filter((time) => timestamp - time < 1000);
  if (recent.length >= 15 || (previous?.status === status && timestamp - (lastEmitted.get(key) ?? -Infinity) < 10000)) return;
  lastEmitted.set(key, timestamp);
  recent.push(timestamp);
  for (const listener of [...listeners]) {
    try { listener(event); } catch { /* Diagnostics cannot change query behavior. */ }
  }
}

/** Executes an explicitly instrumented query and returns its original result. */
export function observeDomQuery<T>(scope: string, method: DomQueryMethod, selector: unknown, query: () => T): T {
  if (typeof selector !== "string") return query();
  let result: T;
  try {
    result = query();
  } catch (error) {
    try {
      if (error && typeof error === "object" && "name" in error && error.name === "SyntaxError") {
        safeReport(scope, method, selector, "invalid");
      }
    } catch { /* Preserve the original exception. */ }
    throw error;
  }
  try {
    const collection = method === "querySelectorAll" || method.startsWith("getElementsBy");
    const empty = result == null || (collection && typeof result === "object" && "length" in result && result.length === 0);
    safeReport(scope, method, selector, empty ? "missing" : "recovered");
  } catch { /* Preserve the original result. */ }
  return result;
}

/** Calls the original method with its receiver, reporting only native DOM targets. */
export function invokeDomQuery<T>(
  scope: string,
  method: DomQueryMethod,
  receiver: unknown,
  original: (selector: string) => T,
  selector: string,
): T {
  const query = () => Reflect.apply(original, receiver, [selector]) as T;
  let nativeTarget = false;
  try {
    nativeTarget =
    (typeof Document !== "undefined" && receiver instanceof Document) ||
    (typeof Element !== "undefined" && receiver instanceof Element) ||
    (typeof ShadowRoot !== "undefined" && receiver instanceof ShadowRoot);
  } catch { /* Exotic receivers must retain their original behavior. */ }
  return nativeTarget ? observeDomQuery(scope, method, selector, query) : query();
}
