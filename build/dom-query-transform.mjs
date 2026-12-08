import ts from "typescript";

const methods = new Set(["closest", "querySelector", "querySelectorAll", "getElementById", "getElementsByClassName", "getElementsByTagName", "getElementsByName"]);

/** Instrument global document calls without modifying DOM prototypes. */
export function transformDomQueries(code, filename, metadata = {}) {
  const source = ts.createSourceFile(filename, code, ts.ScriptTarget.Latest, true);
  if (!/\b(?:querySelector|querySelectorAll|closest|getElementById|getElementsByClassName|getElementsByTagName|getElementsByName)\b/.test(code)) return null;
  if (/\b(?:__rodInvokeDomQuery|__rodReceiver)\b/.test(code)) return null;
  let changed = false;
  function render(node) {
    const start = node.getStart(source);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const access = node.expression;
      const arg = node.arguments[0];
      const optionalReceiver = Boolean(access.questionDotToken);
      const standaloneOptional = optionalReceiver && !node.questionDotToken && !(access.expression.flags & ts.NodeFlags.OptionalChain) && !(node.parent.flags & ts.NodeFlags.OptionalChain);
      if ((!(node.flags & ts.NodeFlags.OptionalChain) || standaloneOptional) && !node.questionDotToken &&
          methods.has(access.name.text) && node.arguments.length === 1 && arg && !ts.isSpreadElement(arg) &&
          access.expression.kind !== ts.SyntaxKind.Super) {
        const pos = source.getLineAndCharacterOfPosition(start);
        const scope = filename + ":" + (pos.line + 1) + ":" + (pos.character + 1);
        changed = true;
        const sourceMetadata = JSON.stringify({ revision: metadata.revision, snippet: metadata.includeSource ? code.slice(start, node.end).slice(0, 1000) : undefined });
        const typeArgs = node.typeArguments?.length ? "<" + node.typeArguments.map((type) => type.getText(source)).join(", ") + ">" : "";
        const bind = "__rodInvokeDomQuery.bind(null, " + JSON.stringify(scope) + ", " + JSON.stringify(access.name.text) + ", __rodReceiver, __rodReceiver." + access.name.text + typeArgs + ")";
        return "((__rodReceiver) => " + (optionalReceiver ? "__rodReceiver == null ? undefined : " : "") + bind + ")(" + render(access.expression) + ")" + (optionalReceiver ? "?.(" : "(") + render(arg) + (sourceMetadata === "{}" ? "" : ", " + sourceMetadata) + ")";
      }
    }
    let cursor = start;
    let result = "";
    ts.forEachChild(node, (child) => {
      const childStart = child.getStart(source);
      result += code.slice(cursor, childStart) + render(child);
      cursor = child.end;
    });
    return result + code.slice(cursor, node.end);
  }
  const result = code.slice(0, source.getStart(source)) + render(source);
  if (!changed) return null;
  return 'import { invokeDomQuery as __rodInvokeDomQuery } from "@/runtime/broto/monkey.js";\n' + result;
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
      const result = transformDomQueries(code, filename.slice(offset + 1), { revision: /^[a-f0-9]{40}$/i.test(process.env.GITHUB_SHA ?? "") ? process.env.GITHUB_SHA : undefined, includeSource: process.env.ROD_DOM_SOURCE_PREVIEW === "1" });
      return result === null ? null : { code: result, map: null };
    },
  };
}
