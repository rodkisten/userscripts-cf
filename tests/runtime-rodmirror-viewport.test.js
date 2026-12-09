import { describe, expect, it } from "vitest";
import {
  indexLines,
  getVisibleLines,
  lineAtOffset,
} from "../src/editor/rodmirror-viewport.ts";

describe("RodMirror viewport", () => {
  it("indexes empty and trailing lines", () => {
    expect(indexLines("")).toEqual([0]);
    expect(indexLines("a\r\nb\n")).toEqual([0, 3, 5]);
  });
  it("maps offsets to logical lines", () => {
    expect(lineAtOffset([0, 3, 5], 4)).toBe(1);
    expect(lineAtOffset([0, 3, 5], 5)).toBe(2);
  });
  it("bounds visible rows for 100,000 lines", () => {
    const starts = indexLines("x\n".repeat(99999) + "x");
    expect(starts).toHaveLength(100000);
    const range = getVisibleLines(starts.length, 1000000, 440, 22);
    expect(range.end - range.start).toBeLessThanOrEqual(45);
    expect(range.before + (range.end - range.start) * 22 + range.after).toBe(
      2200000,
    );
  });
  it("clamps beyond the end", () => {
    expect(getVisibleLines(10, 99999, 440, 22)).toEqual({
      start: 10,
      end: 10,
      before: 220,
      after: 0,
    });
  });
});

import { sliceHighlightedRange } from "../src/editor/rodmirror-token-index.ts";
import { typescriptExtension } from "../src/editor/rodmirror-languages.ts";

describe("Virtual syntax highlighting", () => {
  it("preserves a comment that begins outside the viewport", () => {
    const source = "/* first\nsecond\nthird */\nconst x = 1";
    const start = source.indexOf("second");
    expect(
      sliceHighlightedRange(
        source,
        typescriptExtension.tokenize(source),
        start,
        start + 6,
      ),
    ).toEqual([{ text: "second", kind: "comment" }]);
  });
  it("preserves all visible text with or without tokens", () => {
    const source = "const x = 42";
    expect(
      sliceHighlightedRange(source, typescriptExtension.tokenize(source), 2, 10)
        .map((p) => p.text)
        .join(""),
    ).toBe(source.slice(2, 10));
    expect(sliceHighlightedRange(source, [], 2, 10)).toEqual([
      { text: source.slice(2, 10) },
    ]);
  });
});

import {
  searchSource,
  nextMatchIndex,
} from "../src/editor/rodmirror-search.ts";

describe("Virtual source search", () => {
  it("matches literal metacharacters and ignores case", () => {
    expect(searchSource("A.b a.B axb", "a.b")).toEqual([
      { start: 0, end: 3 },
      { start: 4, end: 7 },
    ]);
  });
  it("bounds matches and wraps navigation", () => {
    expect(searchSource("aaaa", "a", 2)).toHaveLength(2);
    expect(nextMatchIndex(0, 3, -1)).toBe(2);
    expect(nextMatchIndex(2, 3, 1)).toBe(0);
    expect(nextMatchIndex(0, 0, 1)).toBe(-1);
  });
  it("preserves offsets after astral characters", () => {
    expect(searchSource("🪞 Rod", "rod")).toEqual([{ start: 3, end: 6 }]);
  });
});

import { overlaySearch } from "../src/editor/rodmirror-search-highlight.ts";

describe("Search highlight overlay", () => {
  it("clips matches across syntax boundaries without duplicating text", () => {
    const matches = [{ start: 2, end: 6 }];
    expect(overlaySearch("abcd", 0, "keyword", matches, 0)).toEqual([
      { text: "ab", kind: "keyword" },
      { text: "cd", kind: "keyword", match: "active" },
    ]);
    expect(overlaySearch("efgh", 4, "string", matches, 0)).toEqual([
      { text: "ef", kind: "string", match: "active" },
      { text: "gh", kind: "string" },
    ]);
  });
  it("distinguishes passive matches", () => {
    expect(
      overlaySearch("abc", 0, undefined, [{ start: 0, end: 3 }], 1)[0].match,
    ).toBe("other");
  });
});

import {
  findFoldRanges,
  visibleLineMap,
} from "../src/editor/rodmirror-folding.ts";

describe("Virtual folding", () => {
  it("handles nested folds and preserves original line numbers", () => {
    const source = "function f() {\n  if (x) {\n    x()\n  }\n}\nnext()";
    const folds = findFoldRanges(
      source,
      indexLines(source),
      typescriptExtension.tokenize(source),
    );
    expect(folds).toEqual([
      { start: 0, end: 4 },
      { start: 1, end: 3 },
    ]);
    expect(visibleLineMap(6, folds)).toEqual([0, 5]);
    expect(visibleLineMap(6, [folds[1]])).toEqual([0, 1, 4, 5]);
  });
  it("ignores braces in strings and comments", () => {
    const source = 'const x = "{"\n/* } */\nnext()';
    expect(
      findFoldRanges(
        source,
        indexLines(source),
        typescriptExtension.tokenize(source),
      ),
    ).toEqual([]);
  });
  it("preserves all lines when expanded", () => {
    expect(visibleLineMap(4, [])).toEqual([0, 1, 2, 3]);
  });
});

import { RowHeights } from "../src/editor/rodmirror-row-heights.ts";

describe("Variable row geometry", () => {
  it("updates offsets and resolves wrapped rows", () => {
    const rows = new RowHeights(4, 20);
    expect(rows.update(1, 60)).toBe(true);
    expect(rows.offset(2)).toBe(80);
    expect(rows.rowAt(79)).toBe(1);
    expect(rows.rowAt(80)).toBe(2);
    expect(rows.offset(4)).toBe(120);
  });
  it("keeps viewport bounded at 100k rows", () => {
    const rows = new RowHeights(100000, 20);
    rows.update(50000, 100);
    const range = rows.viewport(1000000, 400);
    expect(range.end - range.start).toBeLessThanOrEqual(45);
    expect(rows.offset(100000)).toBe(2000080);
  });
  it("handles empty geometry and rejects invalid measurements", () => {
    const rows = new RowHeights(0, 20);
    expect(rows.viewport(0, 400)).toEqual({
      start: 0,
      end: 0,
      before: 0,
      after: 0,
    });
    expect(rows.update(0, 20)).toBe(false);
  });
});
