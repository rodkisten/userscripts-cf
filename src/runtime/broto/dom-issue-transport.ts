import type { DomQueryDiagnostic } from "./monkey.js";

export const DOM_ISSUE_EVENT = "rod-dock:dom-issue";
export const DOM_ISSUE_REPLAY = "rod-dock:dom-issue-replay";
const history = new Map<string, DomQueryDiagnostic>();
let listening = false;
const pending = new Set<string>();
let scheduled = false;
const BATCH_SIZE = 16;

/** Yield to the host between bounded batches; always deliver the latest snapshot. */
function scheduleFlush(): void {
  if (scheduled || !pending.size) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    let count = 0;
    for (const key of pending) {
      pending.delete(key);
      const issue = history.get(key);
      if (issue) { try { dispatch(issue); } catch { /* Best effort. */ } }
      if (++count >= BATCH_SIZE) break;
    }
    scheduleFlush();
  }, 0);
}

export function domIssueKey(issue: DomQueryDiagnostic): string {
  return JSON.stringify([issue.scope, issue.method, issue.selector]);
}

export function readDomIssue(raw: unknown): DomQueryDiagnostic | null {
  if (typeof raw !== "string" || raw.length > 16000) return null;
  try {
    const item = JSON.parse(raw) as DomQueryDiagnostic;
    if (!item || typeof item.scope !== "string" || item.scope.length > 512 ||
        !item.scope.startsWith("src/userscripts/") ||
        (item.revision !== undefined && (typeof item.revision !== "string" || !/^[a-f0-9]{40}$/i.test(item.revision))) ||
        (item.snippet !== undefined && (typeof item.snippet !== "string" || item.snippet.length > 1000)) ||
        typeof item.selector !== "string" || item.selector.length > 2048 ||
        !["closest", "querySelector", "querySelectorAll", "getElementById", "getElementsByClassName", "getElementsByTagName", "getElementsByName"].includes(item.method) ||
        !["missing", "invalid", "recovered"].includes(item.status) ||
        !Number.isSafeInteger(item.occurrences) || item.occurrences < 0 ||
        !Number.isFinite(item.timestamp) || !Number.isFinite(item.firstSeen) ||
        !Array.isArray(item.buckets) || item.buckets.length > 30 ||
        !item.buckets.every(bucket => bucket && Number.isSafeInteger(bucket.minute) && Number.isSafeInteger(bucket.count) && bucket.count > 0)) return null;
    return item;
  } catch { return null; }
}

function dispatch(issue: DomQueryDiagnostic): void {
  document.dispatchEvent(new CustomEvent(DOM_ISSUE_EVENT, { detail: JSON.stringify(issue) }));
}

export function publishDomIssue(issue: DomQueryDiagnostic, emit = true): void {
  if (typeof document === "undefined") return;
  try {
    const key = domIssueKey(issue);
    history.delete(key);
    history.set(key, issue);
    if (history.size > 256) {
      const oldest = history.keys().next().value;
      if (oldest !== undefined) { history.delete(oldest); pending.delete(oldest); }
    }
    if (!listening) {
      document.addEventListener(DOM_ISSUE_REPLAY, () => {
        for (const key of history.keys()) pending.add(key);
        scheduleFlush();
      });
      listening = true;
    }
    if (emit) { pending.add(key); scheduleFlush(); }
  } catch { /* Best effort, local only. */ }
}
