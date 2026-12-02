import ts from "typescript";
import path from "node:path";

/**
 * Extrai apenas o conteúdo textual dos comentários que precedem imediatamente uma posição na AST,
 * evitando falsos positivos caso strings ou tokens anteriores contenham texto semelhante às diretivas.
 *
 * @param {string} code - Código-fonte completo do arquivo.
 * @param {number} pos - Posição inicial (`getFullStart()`) do nó na AST.
 * @returns {string} Texto concatenado dos comentários encontrados ou string vazia.
 */
function getLeadingCommentsText(code, pos) {
  const ranges = ts.getLeadingCommentRanges(code, pos);
  if (!ranges || ranges.length === 0) return "";
  return ranges.map((r) => code.slice(r.pos, r.end)).join("\n");
}

/**
 * Instrumenta cláusulas `catch` (com identificador simples ou sem binding) em um código JS/TS,
 * injetando uma chamada de diagnóstico (`reportCaught`) no início do bloco `catch` sem alterar
 * expressões existentes e preservando diretivas de topo do arquivo.
 *
 * Diretivas suportadas nos comentários imediatamente anteriores ao `try` ou ao `catch`:
 * - `@rod-diag-ignore` / `@keep`: Ignora a instrumentação do `catch`.
 * - `@rod-diag-critical`: Adiciona o argumento `"error"` à chamada (exceto se `@rod-diag-optional` também estiver presente).
 * - `@rod-diag-optional`: Suprime o nível `"error"` mesmo quando `@rod-diag-critical` está presente.
 *
 * @param {string} code - Código-fonte original a ser analisado e transformado.
 * @param {string} filename - Caminho relativo do arquivo (usado para parse e localização `arquivo:linha:coluna`).
 * @param {string} owner - Identificador do proprietário/userscript extraído do caminho.
 * @returns {string | null} O código transformado com o `import` injetado ao final, ou `null` se nenhum `catch` elegível foi encontrado.
 *
 * @example
 * // Input: catch com identificador simples e diretiva crítica
 * const input1 = `
 * // @rod-diag-critical
 * try {
 *   riskyOperation();
 * } catch (err) {
 *   console.error(err);
 * }
 * `;
 *
 * instrumentCaught(input1, "src/userscripts/meu-script/index.ts", "meu-script");
 * // Output:
 * // // @rod-diag-critical
 * // try {
 * //   riskyOperation();
 * // } catch (err) {
 * // __rodReportCaught(err,"meu-script","src/userscripts/meu-script/index.ts:4:3","error");
 * //   console.error(err);
 * // }
 * //
 * // import { reportCaught as __rodReportCaught } from "@/runtime/ast-diagnostics.js";
 *
 * @example
 * // Input: catch sem binding (Optional Catch Binding)
 * const input2 = `
 * try {
 *   JSON.parse(data);
 * } catch {
 *   return null;
 * }
 * `;
 *
 * instrumentCaught(input2, "src/userscripts/meu-script/utils.js", "meu-script");
 * // Output:
 * // try {
 * //   JSON.parse(data);
 * // } catch (__rodCaughtValue) {
 * // __rodReportCaught(__rodCaughtValue,"meu-script","src/userscripts/meu-script/utils.js:3:3");
 * //   return null;
 * // }
 * //
 * // import { reportCaught as __rodReportCaught } from "@/runtime/ast-diagnostics.js";
 */
export function instrumentCaught(code, filename, owner) {
  if (code.includes("@rod-diag-serialized")) return null;
  const source = ts.createSourceFile(filename, code, ts.ScriptTarget.Latest, true);
  const edits = [];

  let helper = "__rodReportCaught";
  while (code.includes(helper)) helper += "_";

  let synthetic = "__rodCaughtValue";
  while (code.includes(synthetic) || synthetic === helper) synthetic += "_";

  function visit(node) {
    if (ts.isCatchClause(node)) {
      const binding = node.variableDeclaration?.name;
      const leadingComments = getLeadingCommentsText(code, node.getFullStart());
      const parentLeadingComments = ts.isTryStatement(node.parent)
        ? getLeadingCommentsText(code, node.parent.getFullStart())
        : "";
      const directives = leadingComments + "\n" + parentLeadingComments;

      if ((!binding || ts.isIdentifier(binding)) && !/@(?:rod-diag-ignore|keep)\b/.test(directives)) {
        const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
        const location = `${filename}:${line + 1}:${character + 1}`;
        const blockStart = node.block.getStart(source);

        if (!binding) {
          edits.push({
            offset: blockStart,
            order: edits.length,
            text: `(${synthetic}) `,
          });
        }

        const severityArg =
          /@rod-diag-critical\b/.test(directives) && !/@rod-diag-optional\b/.test(directives)
            ? ',"error"'
            : "";

        edits.push({
          offset: blockStart + 1,
          order: edits.length,
          text:
            `\n${helper}(` +
            `${binding ? binding.text : synthetic},` +
            `${JSON.stringify(owner)},` +
            `${JSON.stringify(location.slice(-200))}` +
            `${severityArg});\n`,
        });
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(source);

  if (!edits.length) return null;

  let result = code;
  const sortedEdits = edits.sort((a, b) => b.offset - a.offset || b.order - a.order);
  for (const edit of sortedEdits) {
    result = result.slice(0, edit.offset) + edit.text + result.slice(edit.offset);
  }

  // Append the import to preserve existing directive prologues.
  return `${result}\nimport { reportCaught as ${helper} } from "@/runtime/ast-diagnostics.js";\n`;
}

/**
 * Cria um plugin Vite/Rollup (`enforce: "pre"`) que intercepta arquivos JS/TS dentro de
 * `src/userscripts/<owner>/...` (ignorando `node_modules`) e aplica {@link instrumentCaught}.
 *
 * @returns {import("vite").Plugin} Configuração do plugin para o pipeline de transformação.
 *
 * @example
 * // vite.config.ts
 * import { defineConfig } from "vite";
 * import { rodDiagnosticsPlugin } from "./plugins/rod-diagnostics.js";
 *
 * export default defineConfig({
 *   plugins: [rodDiagnosticsPlugin()],
 * });
 */
export function rodDiagnosticsPlugin() {
  return {
    name: "rod-ast-diagnostics",
    enforce: "pre",
    transform(code, id) {
      const cleanId = id.split("?")[0];
      const filename = path.relative(process.cwd(), cleanId).replaceAll("\\", "/");
      const match = /^src\/userscripts\/([^/]+)\/.*\.[cm]?[jt]sx?$/.exec(filename);
      if (!match || filename.includes("/node_modules/")) return null;
      const result = instrumentCaught(code, filename, match[1]);
      return result === null ? null : { code: result, map: null };
    },
  };
}
