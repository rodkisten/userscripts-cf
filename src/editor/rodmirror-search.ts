export type SearchMatch = { start: number; end: number };

/** Literal search preserves original UTF-16 offsets even for Unicode case folding. */
export function searchSource(
  source: string,
  query: string,
  limit = 5000,
): SearchMatch[] {
  if (!query || limit <= 0) return [];

  const escaped = query.replace(/[.*+?^$${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(escaped, "giu");
  const matches: SearchMatch[] = [];

  for (const match of source.matchAll(pattern)) {
    matches.push({ start: match.index!, end: match.index! + match[0].length });

    if (matches.length >= limit) break;
  }

  return matches;
}

export function nextMatchIndex(
  current: number,
  count: number,
  direction: 1 | -1,
): number {
  if (count <= 0) return -1;

  if (current < 0) return direction === 1 ? 0 : count - 1;

  return (current + direction + count) % count;
}
