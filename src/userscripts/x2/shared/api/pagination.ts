function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Traverse an untrusted GraphQL response without recursion or unbounded work. */
function* visitObjects(root: unknown, max = 30000): Generator<Record<string, unknown>> {
  const queue: unknown[] = [root];
  const visited = new WeakSet<object>();
  for (let offset = 0; offset < queue.length && offset < max; offset++) {
    const item = queue[offset];
    if (!item || typeof item !== "object" || visited.has(item)) {
      continue;
    }
    visited.add(item);
    if (Array.isArray(item)) {
      queue.push(...item.slice(0, Math.min(250, max - queue.length)));
      continue;
    }
    yield item as Record<string, unknown>;
    queue.push(...Object.values(item).slice(0, Math.min(100, max - queue.length)));
  }
}

function listTweetInstructions(response: unknown): unknown[] | null {
  if (!isObject(response) || !isObject(response.data)) return null;
  const list = response.data.list;
  if (!isObject(list) || !isObject(list.tweets_timeline)) return null;
  const timeline = list.tweets_timeline.timeline;
  return isObject(timeline) && Array.isArray(timeline.instructions) ? timeline.instructions : null;
}

export function extractEntries(response: unknown): unknown[] {
  const instructions = listTweetInstructions(response);
  if (instructions) {
    return instructions.flatMap((instruction) => {
      if (!isObject(instruction) || !Array.isArray(instruction.entries)) return [];
      return instruction.entries.filter((entry) => {
        if (!isObject(entry) || !isObject(entry.content) || !isObject(entry.content.itemContent)) return false;
        return entry.content.itemContent.itemType === "TimelineTweet";
      });
    });
  }
  for (const node of visitObjects(response)) {
    for (const field of ["entries", "items_results"]) {
      if (!Array.isArray(node[field])) {
        continue;
      }
      const rows = node[field] as unknown[];
      return rows.filter((item) => {
        if (!isObject(item) || typeof item.entryId !== "string") {
          return true;
        }
        return !["cursor-", "messageprompt-", "module-", "who-to-follow-"].some((prefix) =>
          (item.entryId as string).startsWith(prefix),
        );
      });
    }
  }
  return [];
}

export function findCursor(response: unknown, cursorType = "Bottom"): string | null {
  const instructions = listTweetInstructions(response);
  if (instructions) {
    for (const instruction of instructions) {
      if (!isObject(instruction) || !Array.isArray(instruction.entries)) continue;
      for (const entry of instruction.entries) {
        if (!isObject(entry) || !isObject(entry.content)) continue;
        const content = entry.content;
        if (content.cursorType === cursorType && typeof content.value === "string") return content.value;
      }
    }
    return null;
  }
  for (const node of visitObjects(response)) {
    if (node.cursorType === cursorType && typeof node.value === "string") {
      return node.value;
    }
  }
  for (const node of visitObjects(response)) {
    if (typeof node.next_cursor === "string") {
      return node.next_cursor;
    }
  }
  return null;
}
