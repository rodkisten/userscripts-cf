import type { XEntity } from "@/userscripts/x2/shared/api/types.js";

function record(input: unknown): Record<string, unknown> | null {
  return input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : null;
}

/** Minimal stable user/tweet projection. Keep raw for future parsers, do not guess missing fields. */
export function normalizeEntity(input: unknown, kind: XEntity["kind"]): XEntity | null {
  const node = record(input);
  if (!node) {
    return null;
  }
  const legacy = record(node.legacy);
  const core = record(node.core);
  const handle = core?.screen_name ?? legacy?.screen_name;
  const id = node.rest_id ?? legacy?.id_str;
  if (typeof id !== "string" && typeof id !== "number") {
    return null;
  }
  const typename = node.__typename;
  if (kind === "tweet" && typename !== "Tweet" && typeof legacy?.full_text !== "string") {
    return null;
  }
  if (kind === "user" && typename !== "User" && typeof handle !== "string") {
    return null;
  }
  if (kind === "trend" && typename !== "Trend") {
    return null;
  }
  return {
    id: String(id),
    kind,
    ...(typeof legacy?.full_text === "string" ? { text: legacy.full_text } : {}),
    ...(typeof handle === "string" ? { handle } : {}),
    raw: node,
  };
}

/** Parse nested timeline items, including module itemContent, with bounded traversal. */
export function normalizeEntries(entries: readonly unknown[], kind: XEntity["kind"]): XEntity[] {
  const found: XEntity[] = [];
  const seen = new Set<string>();
  const walked = new WeakSet<object>();
  const stack: unknown[] = [...entries].reverse();
  let visits = 0;
  while (stack.length && visits++ < 30000) {
    const value = stack.pop();
    if (!value || typeof value !== "object" || walked.has(value)) {
      continue;
    }
    walked.add(value);
    if (Array.isArray(value)) {
      for (const item of value.slice(0, Math.min(250, 30000 - stack.length)).reverse()) {
        stack.push(item);
      }
      continue;
    }
    const node = value as Record<string, unknown>;
    const normalized = normalizeEntity(node, kind);
    if (normalized && !seen.has(normalized.id)) {
      seen.add(normalized.id);
      found.push(normalized);
    }
    // A matched entity owns its nested payload; quoted tweets are not timeline entries.
    if (normalized) continue;
    for (const nested of Object.values(node)
      .slice(0, Math.min(100, 30000 - stack.length))
      .reverse()) {
      stack.push(nested);
    }
  }
  return found;
}
