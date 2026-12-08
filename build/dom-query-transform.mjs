import ts from "typescript";

const methods = new Set(["querySelector", "querySelectorAll", "getElementById", "getElementsByClassName", "getElementsByTagName", "getElementsByName"]);

/** Instrument global document calls without modifying DOM prototypes. */
export function transformDomQueries(code, filename) {
  const source = ts.createSourceFile(filename, code, ts.ScriptTarget.Latest, true);
  // Conservative: skip modules with any local document binding or helper collision.
  if (/\b(?:document|__rodObserveDomQuery)\b/.test(code) === false) return null;
  if (/\b__rodObserveDomQuery\b/.test(code)) return null;
  let shadowed = false;
  function check(node) {
    if (ts.isIdentifier(node) && node.text === "document") {
      const parent = node.parent;
      if (!(ts.isPropertyAccessExpression(parent) && parent.expression === node)) shadowed = true;
    }
    ts.forEachChild(node, check);
  }
  check(source);
  if (shadowed) return null;
  const edits = [];
  function visit(node) {
    if (ts.isCallExpression(node) && !node.questionDotToken && ts.isPropertyAccessExpression(node.expression)) {
      const { expression, name, questionDotToken } = node.expression;
      const arg = node.arguments[0];
      if (!questionDotToken && ts.isIdentifier(expression) && expression.text === "document" && methods.has(name.text) && node.arguments.length === 1 && arg && !ts.isSpreadElement(arg)) {
        const start = node.getStart(source);
        const pos = source.getLineAndCharacterOfPosition(start);
        const scope = filename + ":" + (pos.line + 1) + ":" + (pos.character + 1);
        const prefix = code.slice(start, arg.getStart(source));
        const suffix = code.slice(arg.end, node.end);
        const call = prefix + "__rodSelector" + suffix;
        edits.push({ start, end: node.end, text: "((__rodSelector) => __rodObserveDomQuery(" + JSON.stringify(scope) + ", " + JSON.stringify(name.text) + ", __rodSelector, () => " + call + "))(" + arg.getText(source) + ")" });
        return;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!edits.length) return null;
  for (const edit of edits.reverse()) code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
  return 'import { observeDomQuery as __rodObserveDomQuery } from "@/runtime/broto/monkey.js";\n' + code;
}

export function domQueryDiagnosticsPlugin() {
  return {
    name: "rod-dom-query-diagnostics",
    enforce: "pre",
    transform(code, id) {
      const filename = id.split("?")[0].replaceAll("\\", "/");
      const marker = "/src/userscripts/";
      const offset = filename.lastIndexOf(marker);
      if (offset < 0 || filename.includes("/node_modules/") || !/\.[jt]sx?$/.test(filename)) return null;
      const result = transformDomQueries(code, filename.slice(offset + 1));
      return result === null ? null : { code: result, map: null };
    },
  };
}
