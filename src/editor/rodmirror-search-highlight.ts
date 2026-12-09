import type { SearchMatch } from "./rodmirror-search";
import type { TokenKind } from "./rodmirror-types";

/** Overlay non-overlapping search ranges onto an existing syntax segment. */
export function overlaySearch(
  text: string,
  offset: number,
  kind: TokenKind | undefined,
  matches: readonly SearchMatch[],
  active: number,
) {
  const parts: {
    text: string;
    kind?: TokenKind;
    match?: "active" | "other";
  }[] = [];
  const end = offset + text.length;

  let low = 0;
  let high = matches.length;

  while (low < high) {
    const mid = (low + high) >>> 1;

    if (matches[mid].end <= offset) low = mid + 1;
    else high = mid;
  }

  let cursor = offset;

  for (let i = low; i < matches.length && matches[i].start < end; i++) {
    const from = Math.max(cursor, matches[i].start);
    const to = Math.min(end, matches[i].end);

    if (to <= from) continue;

    if (from > cursor)
      parts.push({ text: text.slice(cursor - offset, from - offset), kind });

    parts.push({
      text: text.slice(from - offset, to - offset),
      kind,
      match: i === active ? "active" : "other",
    });
    cursor = to;
  }

  if (cursor < end) parts.push({ text: text.slice(cursor - offset), kind });

  return parts;
}
