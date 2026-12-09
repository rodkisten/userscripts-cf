import { parse } from "acorn";
import { classifyVendorRanges } from "./vendor-attribution.mjs";

// Preserve every token, comment and line terminator. Only remove redundant
// horizontal whitespace between tokens inside vendor-attributed statements.
export function compactVendorWhitespace(code, map) {
  const classified = classifyVendorRanges(code, map);
  const attribution = { vendor: 0, local: 0, mixed: 0, unknown: 0 };

  for (const range of classified)
    attribution[range.kind] += range.end - range.start;

  const ranges = classified.filter((range) => range.kind === "vendor");
  const comments = [];
  const tokens = [];
  const originalAst = parse(code, {
    ecmaVersion: "latest",
    onComment: comments,
    onToken: tokens,
  });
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

    if (/^[\t \r\n]+$/.test(gap) && /[\r\n]/.test(gap)) {
      const left = items[i - 1];
      const right = items[i];
      // A semicolon already terminates the preceding statement. Never
      // remove a line terminator next to a comment or an ASI-sensitive token.
      const join =
        process.env.ROD_VENDOR_JOIN_LINES === "1" &&
        left.type?.label === ";" &&
        typeof right.type?.label === "string";
      const value = join ? "" : gap.replace(/[ \t]+(?=\r?\n|$)/g, "");

      if (value !== gap) edits.push({ start, end, value });

      continue;
    }

    if (!/^[ \t]+$/.test(gap)) continue;

    const left = code[start - 1] || "";
    const right = code[end] || "";
    // Only remove spaces adjacent to unambiguous delimiters.
    // Never join operators, identifiers, numbers or comment delimiters.
    if (/[;,{}()\[\]]/.test(left) || /[;,{}()\[\]]/.test(right)) {
      edits.push({ start, end, value: "" });
    } else if (gap.length > 1) edits.push({ start, end, value: " " });
  }

  const parts = [];

  let offset = 0;

  for (const edit of edits) {
    parts.push(code.slice(offset, edit.start), edit.value);
    offset = edit.end;
  }

  parts.push(code.slice(offset));

  const compacted = parts.join("");
  const options = { ecmaVersion: "latest", sourceType: "script" };
  const outputComments = [];
  const outputTokens = [];
  const outputAst = parse(compacted, {
    ...options,
    onComment: outputComments,
    onToken: outputTokens,
  });
  const signature = (source, entries) =>
    entries.map((entry) => source.slice(entry.start, entry.end));

  if (
    JSON.stringify(signature(code, tokens)) !==
      JSON.stringify(signature(compacted, outputTokens)) ||
    JSON.stringify(signature(code, comments)) !==
      JSON.stringify(signature(compacted, outputComments))
  ) {
    throw new Error("Vendor compaction changed tokens or comments");
  }

  const normalize = (key, value) =>
    ["start", "end", "loc", "range"].includes(key)
      ? undefined
      : typeof value === "bigint"
        ? String(value) + "n"
        : value;

  if (
    JSON.stringify(originalAst, normalize) !==
    JSON.stringify(outputAst, normalize)
  ) {
    throw new Error("Vendor compaction changed AST");
  }

  return {
    attribution,
    code: compacted,
    edits: edits.length,
    savedBytes: Buffer.byteLength(code) - Buffer.byteLength(compacted),
  };
}
