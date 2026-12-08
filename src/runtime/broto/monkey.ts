/** Script-local DOM diagnostics. Never patches browser objects or prototypes. */
export type DomQueryMethod = "querySelector" | "querySelectorAll" | "closest" | "getElementById" | "getElementsByClassName" | "getElementsByTagName" | "getElementsByName";

export interface DomQueryDiagnostic {
  readonly scope: string;
  readonly revision?: string;
  readonly snippet?: string;
  readonly method: DomQueryMethod;
  readonly selector: string;
  readonly status: "missing" | "invalid" | "recovered";
  readonly occurrences: number;
  readonly timestamp: number;
  readonly firstSeen: number;
  readonly buckets: readonly { minute: number; count: number }[];
}

import { publishDomIssue } from "./dom-issue-transport.js";

type Listener = (event: DomQueryDiagnostic) => void;
const listeners = new Set<Listener>();
const journal = new Map<string, DomQueryDiagnostic>();
const lastEmitted = new Map<string, number>();
const recent: number[] = [];
let reporting = false;
let unresolved = 0;

function safeReport(scope: string, method: DomQueryMethod, selector: string, status: DomQueryDiagnostic["status"], source?: { revision?: string; snippet?: string }): void {
  if (reporting) return;
  reporting = true;
  try { report(scope, method, selector, status, source); } catch { /* Observability must not affect execution. */ } finally { reporting = false; }
}

export function subscribeDomQueries(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function inspectDomQueries(): readonly DomQueryDiagnostic[] {
  return [...journal.values()];
}

function report(scope: string, method: DomQueryMethod, selector: string, status: DomQueryDiagnostic["status"], source?: { revision?: string; snippet?: string }): void {
  if (selector.startsWith("[data-optional")) return;
  const key = JSON.stringify([scope, method, selector]);
  const previous = journal.get(key);
  if (status === "recovered" && (!previous || previous.status === "recovered")) return;
  const timestamp = Date.now();
  const minute = Math.floor(timestamp / 60000);
  const buckets = (previous?.buckets ?? []).filter(bucket => bucket.minute >= minute - 29);
  if (status !== "recovered") {
    const last = buckets[buckets.length - 1];
    if (last?.minute === minute) buckets[buckets.length - 1] = { minute, count: last.count + 1 };
    else buckets.push({ minute, count: 1 });
  }
  const event = Object.freeze({ ...source, scope, method, selector, status, timestamp, firstSeen: previous?.firstSeen ?? timestamp, buckets: Object.freeze(buckets), occurrences: status === "recovered" ? previous?.occurrences ?? 0 : (previous?.occurrences ?? 0) + 1 });
  if (status === "recovered") unresolved--;
  else if (!previous || previous.status === "recovered") unresolved++;
  journal.delete(key);
  journal.set(key, event);
  if (journal.size > 256) {
    const oldest = journal.keys().next().value;
    if (oldest !== undefined) {
      if (journal.get(oldest)?.status !== "recovered") unresolved--;
      journal.delete(oldest);
      lastEmitted.delete(oldest);
    }
  }
  while (recent.length && timestamp - recent[0]! >= 1000) recent.shift();
  if (recent.length >= 15 || (previous?.status === status && timestamp - (lastEmitted.get(key) ?? -Infinity) < 10000)) { publishDomIssue(event, false, key); return; }
  lastEmitted.set(key, timestamp);
  publishDomIssue(event, true, key);
  recent.push(timestamp);
  for (const listener of [...listeners]) {
    try { listener(event); } catch { /* Diagnostics cannot change query behavior. */ }
  }
}

/** Executes an explicitly instrumented query and returns its original result. */
export function observeDomQuery<T>(scope: string, method: DomQueryMethod, selector: unknown, query: () => T, source?: { revision?: string; snippet?: string }): T {
  if (typeof selector !== "string") return query();
  let result: T;
  try {
    result = query();
  } catch (error) {
    try {
      if (error && typeof error === "object" && "name" in error && error.name === "SyntaxError") {
        safeReport(scope, method, selector, "invalid", source);
      }
    } catch { /* Preserve the original exception. */ }
    throw error;
  }
  try {
    const collection = method === "querySelectorAll" || method.startsWith("getElementsBy");
    const empty = result == null || (collection && typeof result === "object" && "length" in result && result.length === 0);
    // Successful queries need no journal work when there are no outstanding issues.
    if (empty || unresolved > 0) safeReport(scope, method, selector, empty ? "missing" : "recovered", source);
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
  source?: { revision?: string; snippet?: string },
): T {
  const query = () => Reflect.apply(original, receiver, [selector]) as T;
  return isNativeTarget(receiver) ? observeDomQuery(scope, method, selector, query, source) : query();
}

/** Use the native Node brand getter, which also accepts nodes from other realms. */
let nativeNodeTypeGetter: (() => unknown) | undefined;

function isNativeTarget(receiver: unknown): boolean {
  try {
    if (typeof Node === "undefined") return false;
    const getter = nativeNodeTypeGetter ??= Object.getOwnPropertyDescriptor(Node.prototype, "nodeType")?.get;
    if (!getter) return false;
    const kind: unknown = Reflect.apply(getter, receiver, []);
    return kind === 1 || kind === 9 || kind === 11;
  } catch {
    return false;
  }
}
