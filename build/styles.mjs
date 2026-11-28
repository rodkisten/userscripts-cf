import fs from "node:fs";
import postcss from "postcss";

const directory = new URL("../src/styles/", import.meta.url);
export const TOKENS_PATH = new URL("tokens.css", directory).pathname;
export const CORE_PATH = new URL("core.css", directory).pathname;

let cachedTokensNodes = null;
let cachedCoreNodes = null;

export function invalidateBaseCache() {
  cachedTokensNodes = null;
  cachedCoreNodes = null;
}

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

const NON_IMPORTANT_ATRULES = new Set([
  "property",
  "font-face",
  "counter-style",
  "font-palette-values",
  "page",
  "position-try",
]);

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

export function stylesPipeline({ scope = "module", includeBase = true } = {}) {
  const plugins = [];

  if (includeBase) {
    plugins.push({
      postcssPlugin: "rodx-shared-design-system",
      Once(root) {
        const filename = root.source?.input.file || "";
        if (filename.endsWith("/tokens.css")) return;

        const baseNodes = getBaseNodes(!filename.endsWith("/core.css"));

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
