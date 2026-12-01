import ts from "typescript";
import path from "node:path";

// Instrument simple and omitted catch bindings without wrapping expressions.
export function instrumentCaught(code, filename, owner) {
  const source = ts.createSourceFile(filename, code, ts.ScriptTarget.Latest, true);
  const edits = [];
  let helper = "__rodReportCaught";
  while (code.includes(helper)) helper += "_";
  let synthetic = "__rodCaughtValue";
  while (code.includes(synthetic)) synthetic += "_";
  function visit(node) {
    if (ts.isCatchClause(node)) {
      const binding = node.variableDeclaration?.name;
      const leading = code.slice(node.getFullStart(), node.getStart(source));
      const parentLeading = ts.isTryStatement(node.parent)
        ? code.slice(node.parent.getFullStart(), node.parent.getStart(source))
        : "";
      const directives = leading + "\n" + parentLeading;
      if ((!binding || ts.isIdentifier(binding)) && !/@(?:rod-diag-ignore|keep)\b/.test(directives)) {
        const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
        const location = filename + ":" + (line + 1) + ":" + (character + 1);
        if (!binding) edits.push({ offset: node.block.getStart(source), text: "(" + synthetic + ") " });
        edits.push({
          offset: node.block.getStart(source) + 1,
          text:
            "\n" +
            helper +
            "(" +
            (binding ? binding.text : synthetic) +
            "," +
            JSON.stringify(owner) +
            "," +
            JSON.stringify(location.slice(-200)) +
            (/@rod-diag-critical\b/.test(directives) && !/@rod-diag-optional\b/.test(directives)
              ? ',"error"'
              : "") +
            ");\n",
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!edits.length) return null;
  let result = code;
  for (const edit of edits.sort((a, b) => b.offset - a.offset)) {
    result = result.slice(0, edit.offset) + edit.text + result.slice(edit.offset);
  }
  // Append the import to preserve existing directive prologues.
  return result + "\nimport { reportCaught as " + helper + ' } from "@/runtime/ast-diagnostics.js";\n';
}

export function rodDiagnosticsPlugin() {
  return {
    name: "rod-ast-diagnostics",
    enforce: "pre",
    transform(code, id) {
      const filename = path.relative(process.cwd(), id.split("?")[0]).replaceAll("\\", "/");
      const match = /^src\/userscripts\/([^/]+)\/.*\.[cm]?[jt]sx?$/.exec(filename);
      if (!match || filename.includes("/node_modules/")) return null;
      const result = instrumentCaught(code, filename, match[1]);
      return result === null ? null : { code: result, map: null };
    },
  };
}
