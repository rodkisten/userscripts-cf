import type { LexerToken, TokenKind } from "./rodmirror-types";

/** Scanner tokens are ordered, non-overlapping UTF-16 ranges. */
export function sliceHighlightedRange(
  source: string,
  tokens: readonly LexerToken[],
  start: number,
  end: number,
) {
  const parts: { text: string; kind?: TokenKind }[] = [];

  let low = 0;
  let high = tokens.length;

  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);

    if (tokens[mid].end <= start) low = mid + 1;
    else high = mid;
  }

  let cursor = start;

  for (let i = low; i < tokens.length && tokens[i].start < end; i++) {
    const token = tokens[i];
    const from = Math.max(cursor, token.start);
    const to = Math.min(end, token.end);

    if (to <= from) continue;

    if (from > cursor) parts.push({ text: source.slice(cursor, from) });

    parts.push({ text: source.slice(from, to), kind: token.kind });
    cursor = to;
  }

  if (cursor < end) parts.push({ text: source.slice(cursor, end) });

  return parts;
}
