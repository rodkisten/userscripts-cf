import path from "node:path";

/**
 * Adiciona banners compactos no início e fim de cada módulo no bundle final.
 * @param {{ ignoreNodeModules?: boolean, extensions?: string[] }} options
 * @returns {import('vite').Plugin}
 */
export function fileBanners(options = {}) {
  const {
    ignoreNodeModules = true,
    extensions = [".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"],
  } = options;

  let rootDir = process.cwd();

  const makeBanner = (filePath, boundary) => {
    return `/* [${boundary}] ${filePath} */`;
  };

  return {
    name: "file-banners",
    enforce: "post",

    configResolved(config) {
      rootDir = config.root;
    },

    transform(code, id) {
      // Ignora módulos virtuais do Rollup/Vite (ex: \0vite/preload-helper)
      if (id.startsWith("\0")) return null;

      // Separa o caminho real de query strings (?inline, ?raw, etc.)
      const [cleanId, query] = id.split("?");

      if (ignoreNodeModules && cleanId.includes("node_modules")) {
        return null;
      }

      const ext = path.extname(cleanId);
      if (!extensions.includes(ext)) {
        return null;
      }

      const relPath = path.relative(rootDir, cleanId).replace(/\\/g, "/");
      if (relPath === ".." || relPath.startsWith("../") || path.isAbsolute(relPath)) return null;
      const displayLabel = query ? `${relPath}?${query}` : relPath;

      const header = makeBanner(displayLabel, "INÍCIO");
      const footer = makeBanner(displayLabel, "FIM");

      return {
        code: `${header}\n\n${code}\n\n${footer}\n`,
        map: null,
      };
    },
  };
}
