import { parse } from "@babel/parser";

// Only rewrite expression positions. Literal keys, module specifiers and
// other grammar positions requiring strings must retain their original syntax.
export function readableStrings(source) {
  const ast = parse(source, { sourceType: "unambiguous" });
  const replacements = [];

  function visit(value, parent, field) {
    if (!value || typeof value !== "object") return;
    const expression =
      (parent?.type === "VariableDeclarator" && field === "init") ||
      (parent?.type === "ObjectProperty" && field === "value" && !parent.shorthand) ||
      (parent?.type === "AssignmentExpression" && field === "right") ||
      (parent?.type === "CallExpression" && field === "arguments") ||
      (parent?.type === "ArrayExpression" && field === "elements");
    if (value.type === "StringLiteral" && expression && value.value.includes("\n")) {
      const escaped = value.value
        .replace(/\\/g, "\\\\")
        .replace(/`/g, "\\`")
        .replace(/\$\{/g, "\\${")
        .replace(/\r/g, "\\r");
      replacements.push({ start: value.start, end: value.end, code: "`" + escaped + "`" });
      return;
    }
    for (const [key, item] of Object.entries(value)) {
      if (["loc", "start", "end", "extra", "comments", "tokens"].includes(key)) continue;
      if (Array.isArray(item)) item.forEach((child) => visit(child, value, key));
      else visit(item, value, key);
    }
  }

  visit(ast);
  for (const item of replacements.sort((a, b) => b.start - a.start)) {
    source = source.slice(0, item.start) + item.code + source.slice(item.end);
  }
  return source;
}
