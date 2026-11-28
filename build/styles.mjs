import fs from "node:fs";
import postcss from "postcss";

const directory = new URL("../src/styles/", import.meta.url);

/** Caminhos absolutos dos arquivos base do Design System. */
export const TOKENS_PATH = new URL("tokens.css", directory).pathname;
export const CORE_PATH = new URL("core.css", directory).pathname;

// Cache em memória das ASTs já parseadas para evitar I/O síncrono de disco e
// re-parsing repetido a cada componente CSS processado durante o build.
let cachedTokensNodes = null;
let cachedCoreNodes = null;

/**
 * Invalida o cache em memória de `tokens.css` e `core.css`.
 * Deve ser chamada pelo hook `watchChange` do bundler quando esses arquivos mudarem.
 */
export function invalidateBaseCache() {
  cachedTokensNodes = null;
  cachedCoreNodes = null;
}

/**
 * Retorna clones limpos dos nós da AST dos arquivos base (`tokens.css` e opcionalmente `core.css`).
 *
 * Nota: O `.clone()` é obrigatório porque o PostCSS muta os nós ao inseri-los em outra
 * árvore (`root.prepend`) e ao adicionar `!important` nas etapas seguintes.
 *
 * @param {boolean} includeCore - Se `true`, inclui `core.css` além de `tokens.css`.
 * @returns {import("postcss").ChildNode[]} Lista de nós AST prontos para inserção.
 */
function getBaseNodes(includeCore) {
  if (!cachedTokensNodes) {
    cachedTokensNodes = postcss.parse(fs.readFileSync(TOKENS_PATH, "utf8"), {
      from: TOKENS_PATH,
    }).nodes;
  }
  if (includeCore && !cachedCoreNodes) {
    cachedCoreNodes = postcss.parse(fs.readFileSync(CORE_PATH, "utf8"), {
      from: CORE_PATH,
    }).nodes;
  }

  return includeCore
    ? [...cachedTokensNodes.map((n) => n.clone()), ...cachedCoreNodes.map((n) => n.clone())]
    : cachedTokensNodes.map((n) => n.clone());
}

/**
 * At-rules CSS cujos descritores internos NÃO aceitam `!important` pela especificação
 * (adicionar `!important` dentro delas torna a declaração inválida e ignorada pelo browser).
 */
const NON_IMPORTANT_ATRULES = new Set([
  "property",
  "font-face",
  "counter-style",
  "font-palette-values",
  "page",
  "position-try",
]);

/**
 * Verifica se uma declaração CSS está aninhada dentro de uma at-rule que proíbe `!important`
 * (como `@property`, `@font-face` ou `@keyframes` / `@-webkit-keyframes`).
 *
 * @param {import("postcss").Declaration} node
 * @returns {boolean}
 */
function isNonImportantContext(node) {
  let parent = node.parent;
  while (parent && parent.type !== "root") {
    if (parent.type === "atrule") {
      const name = parent.name.toLowerCase();
      if (NON_IMPORTANT_ATRULES.has(name) || name.endsWith("keyframes")) {
        return true;
      }
    }
    parent = parent.parent;
  }
  return false;
}

/**
 * Constrói a lista de plugins PostCSS usados para preparar o CSS antes do `lightningcss`.
 *
 * Responsabilidades:
 * 1. `rodx-shared-design-system`: Injeta `tokens.css` e `core.css` no topo do arquivo,
 *    preservando eventuais `@import` externos no início absoluto da folha de estilos.
 * 2. `rodx-priority`: Adiciona `!important` em todas as propriedades válidas quando
 *    `scope !== "shadow"`, garantindo que os estilos do userscript vençam a especificidade
 *    do CSS da página hospedeira.
 *
 * Nota: O transpile de CSS Nesting fica a cargo do `lightningcss` na etapa posterior.
 *
 * @param {Object} options
 * @param {"module" | "shadow"} [options.scope="module"] - Escopo de isolamento do CSS.
 * @param {boolean} [options.includeBase=true] - Define se injeta tokens e estilos core.
 * @returns {import("postcss").AcceptedPlugin[]}
 */
export function stylesPipeline({ scope = "module", includeBase = true } = {}) {
  const plugins = [];

  if (includeBase) {
    plugins.push({
      postcssPlugin: "rodx-shared-design-system",
      Once(root) {
        const filename = root.source?.input.file || "";

        // `tokens.css` é a raiz do design system e não deve importar a si mesmo
        if (filename.endsWith("/tokens.css")) return;

        // `core.css` recebe apenas `tokens.css`; os demais recebem ambos
        const baseNodes = getBaseNodes(!filename.endsWith("/core.css"));

        // Pela spec CSS, regras `@import` só são válidas se vierem antes de qualquer
        // outra regra (exceto `@charset` e `@layer`). Extraímos os `@import` existentes
        // para recolocá-los no topo após a injeção dos tokens.
        const imports = [];
        root.walkAtRules("import", (rule) => {
          imports.push(rule);
          rule.remove();
        });

        root.prepend(baseNodes);
        if (imports.length > 0) {
          root.prepend(imports);
        }
      },
    });
  }

  // No escopo `shadow`, o isolamento do Shadow DOM torna o `!important` global desnecessário
  if (scope !== "shadow") {
    plugins.push({
      postcssPlugin: "rodx-priority",
      OnceExit(root) {
        root.walkDecls((declaration) => {
          if (!isNonImportantContext(declaration)) {
            declaration.important = true;
          }
        });
      },
    });
  }

  return plugins;
}
