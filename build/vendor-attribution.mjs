import { parse } from "acorn";

const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const digits = new Map([...alphabet].map((char, index) => [char, index]));

function decode(segment) {
  const values = [];

  let value = 0;
  let shift = 0;

  for (const char of segment) {
    const digit = digits.get(char);

    if (digit === undefined || shift > 30)
      throw new Error("Invalid source map VLQ");

    value += (digit & 31) * 2 ** shift;

    if (digit & 32) shift += 5;
    else {
      values.push(value % 2 ? -Math.floor(value / 2) : Math.floor(value / 2));
      value = 0;
      shift = 0;
    }
  }

  if (shift) throw new Error("Incomplete source map VLQ");

  return values;
}

// A mapping describes a generated position, not proof of ownership of every byte.
// Unmapped prefixes and lines remain unknown.
export function classifyVendorRanges(code, map) {
  if (!map || typeof map.mappings !== "string" || !Array.isArray(map.sources))
    return [];

  const lines = code.split("\n");
  const spans = [];

  let offset = 0;
  let source = 0;

  const mappings = map.mappings.split(";");

  for (let line = 0; line < lines.length; line++) {
    let column = 0;
    let previous = 0;
    let kind = "unknown";

    const length = lines[line].length;

    for (const segment of (mappings[line] || "").split(",").filter(Boolean)) {
      const fields = decode(segment);

      if (![1, 4, 5].includes(fields.length))
        throw new Error("Invalid source map segment");

      column += fields[0];

      if (column < previous || column > length)
        throw new Error("Invalid generated column");

      if (column > previous)
        spans.push({ start: offset + previous, end: offset + column, kind });

      if (fields.length > 1) {
        source += fields[1];

        const name = map.sources[source];

        kind =
          typeof name !== "string"
            ? "unknown"
            : /(?:^|\/)node_modules\//.test(name.replaceAll("\\", "/"))
              ? "vendor"
              : "local";
      } else kind = "unknown";

      previous = column;
    }

    if (previous < length)
      spans.push({ start: offset + previous, end: offset + length, kind });

    offset += length + 1;
  }

  const ast = parse(code, { ecmaVersion: "latest", sourceType: "script" });
  const statements = [];
  // Descend only into the outer IIFE; never rewrite nested expression fragments.
  for (const node of ast.body) {
    const expression =
      node.type === "ExpressionStatement"
        ? node.expression
        : node.type === "VariableDeclaration" && node.declarations.length === 1
          ? node.declarations[0].init
          : null;
    const call = expression?.type === "CallExpression" ? expression : null;

    if (
      call &&
      ["FunctionExpression", "ArrowFunctionExpression"].includes(
        call.callee.type,
      ) &&
      call.callee.body.type === "BlockStatement"
    )
      statements.push(...call.callee.body.body);
    else statements.push(node);
  }

  let cursor = 0;

  return statements.map((node) => {
    while (cursor < spans.length && spans[cursor].end <= node.start) cursor++;

    const kinds = new Set();

    for (let i = cursor; i < spans.length && spans[i].start < node.end; i++) {
      if (
        /\S/.test(
          code.slice(
            Math.max(node.start, spans[i].start),
            Math.min(node.end, spans[i].end),
          ),
        )
      )
        kinds.add(spans[i].kind);
    }

    return {
      start: node.start,
      end: node.end,
      kind: kinds.size === 1 ? [...kinds][0] : kinds.size ? "mixed" : "unknown",
    };
  });
}
