import { tokenizer, parse } from "acorn";
import { classifyVendorRanges } from "./vendor-attribution.mjs";

// Preserve every token, comment and line terminator. Only remove redundant
// horizontal whitespace between tokens inside vendor-attributed statements.
export function compactVendorWhitespace(code, map) {
  const ranges = classifyVendorRanges(code, map).filter(range => range.kind === "vendor");
  const comments = [];
  const tokens = [...tokenizer(code, { ecmaVersion: "latest", onComment: comments })];
  const items = [...tokens, ...comments].sort((a, b) => a.start - b.start);
  const edits = [];
  let cursor = 0;
  for (let i = 1; i < items.length; i++) {
    const start = items[i - 1].end;
    const end = items[i].start;
    while (cursor < ranges.length && ranges[cursor].end < end) cursor++;
    const range = ranges[cursor];
    if (!range || start < range.start || end > range.end) continue;
    const gap = code.slice(start, end);
    if (/^[ \t]{2,}$/.test(gap)) edits.push({ start, end, value: " " });
  }
  const parts = [];
  let offset = 0;
  for (const edit of edits) {
    parts.push(code.slice(offset, edit.start), edit.value);
    offset = edit.end;
  }
  parts.push(code.slice(offset));
  const compacted = parts.join("");
  parse(compacted, { ecmaVersion: "latest", sourceType: "script" });
  return { code: compacted, edits: edits.length, savedBytes: Buffer.byteLength(code) - Buffer.byteLength(compacted) };
}
