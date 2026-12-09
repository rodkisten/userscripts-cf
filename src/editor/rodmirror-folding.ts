import type { LexerToken } from "./rodmirror-types";
import { lineAtOffset } from "./rodmirror-viewport";

export type FoldRange = { start: number; end: number };

/** Discover multiline brace blocks, ignoring scanner-recognized strings and comments. */
export function findFoldRanges(
  source: string,
  starts: readonly number[],
  tokens: readonly LexerToken[],
): FoldRange[] {
  const stack: number[] = [];
  const ranges: FoldRange[] = [];

  let tokenIndex = 0;

  for (let i = 0; i < source.length; i++) {
    while (tokenIndex < tokens.length && tokens[tokenIndex].end <= i)
      tokenIndex++;

    const token = tokens[tokenIndex];

    if (
      token &&
      token.start <= i &&
      (token.kind === "string" || token.kind === "comment")
    ) {
      i = token.end - 1;
      continue;
    }

    if (source[i] === "{") stack.push(i);
    else if (source[i] === "}" && stack.length) {
      const start = lineAtOffset(starts, stack.pop()!);
      const end = lineAtOffset(starts, i);

      if (end > start) ranges.push({ start, end });
    }
  }

  return ranges.sort((a, b) => a.start - b.start || b.end - a.end);
}

/** Map visible rows to original logical lines, including nested collapsed blocks. */
export function visibleLineMap(
  count: number,
  collapsed: readonly FoldRange[],
): number[] {
  const sorted = [...collapsed].sort(
    (a, b) => a.start - b.start || b.end - a.end,
  );
  const result: number[] = [];

  let cursor = 0;
  let hiddenThrough = -1;

  for (let line = 0; line < count; line++) {
    if (line > hiddenThrough) result.push(line);

    while (cursor < sorted.length && sorted[cursor].start <= line) {
      hiddenThrough = Math.max(hiddenThrough, sorted[cursor].end);
      cursor++;
    }
  }

  return result;
}
