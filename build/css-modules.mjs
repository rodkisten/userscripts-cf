import fs from "node:fs/promises";
import path from "node:path";
import postcss from "postcss";
import { transform } from "lightningcss";
import {
  stylesPipeline,
  TOKENS_PATH,
  CORE_PATH,
  invalidateBaseCache,
} from "./styles.mjs";
import { deduplicateCSS } from "./css-deduplicate.mjs";

const STATE_CLASSES = new Set([
  "open",
  "active",
  "invalid",
  "bad",
  "block-node-bad",
  "dragging",
  "drag-over",
  "on",
  "selected",
  "sent",
  "busy",
  "error",
  "warning",
]);

const CLASS_SELECTOR_RE = /\.([a-zA-Z_][\w-]*)/g;
const SAFARI_15_TARGET = { safari: 15 << 16 };
const CSS_MODULES_CONFIG = { pattern: "rodx_[local]_[hash]" };

/** Preserva classes de estado públicas sem hash no CSS Modules. */
function globalStateClassesPlugin() {
  return {
    postcssPlugin: "global-state-classes",
    Rule(rule) {
      if (!rule.selector.includes(".")) return;
      rule.selector = rule.selector.replace(CLASS_SELECTOR_RE, (match, name) =>
        STATE_CLASSES.has(name) ? `:global(${match})` : match,
      );
    },
  };
}

/** Inline CSS Modules: userscripts cannot load a sidecar stylesheet. */
export function inlineCSSModules() {
  // Inicializa os processadores PostCSS uma única vez por build
  const shadowProcessor = postcss(stylesPipeline({ scope: "shadow" }));
  const moduleProcessor = postcss([
    ...stylesPipeline({ scope: "module" }),
    globalStateClassesPlugin(),
  ]);

  return {
    name: "userscripts-inline-css-modules",
    enforce: "pre",

    resolveId(source, importer) {
      if (importer && (source.endsWith(".module.css") || source.endsWith(".shadow.css"))) {
        return path.resolve(path.dirname(importer), source) + ".js";
      }
    },

    // Invalida o cache em memória caso tokens.css ou core.css mudem em watch mode
    watchChange(id) {
      if (id === TOKENS_PATH || id === CORE_PATH) {
        invalidateBaseCache?.();
      }
    },

    async load(id) {
      if (!id.endsWith(".module.css.js") && !id.endsWith(".shadow.css.js")) return;

      const cssPath = id.slice(0, -3);

      // Garante rebuild incremental quando o CSS ou os tokens base forem alterados
      this.addWatchFile(cssPath);
      this.addWatchFile(TOKENS_PATH);
      this.addWatchFile(CORE_PATH);

      const shadowScoped = cssPath.endsWith(".shadow.css");
      const rawCSS = await fs.readFile(cssPath, "utf8");
      const processor = shadowScoped ? shadowProcessor : moduleProcessor;

      // 1 passada única de PostCSS (tokens + !important + :global)
      const processed = await processor.process(rawCSS, { from: cssPath });

      if (shadowScoped) {
        const result = transform({
          filename: cssPath,
          code: Buffer.from(processed.css),
          targets: SAFARI_15_TARGET,
          minify: true,
        });
        return `export const css = ${JSON.stringify(result.code.toString())}; export default {};`;
      }

      const result = transform({
        filename: cssPath,
        code: Buffer.from(processed.css),
        targets: SAFARI_15_TARGET,
        minify: true,
        cssModules: CSS_MODULES_CONFIG,
      });

      const classes = Object.fromEntries(
        Object.entries(result.exports || {}).map(([key, value]) => [key, value.name]),
      );

      const originalCSS = result.code.toString();
      const optimized = deduplicateCSS(originalCSS);
      const savedBytes = Buffer.byteLength(originalCSS) - Buffer.byteLength(optimized.css);

      if (savedBytes > 0) {
        console.info(
          `[css-dedup] ${path.basename(cssPath)}: ${optimized.merged} merged rules, ${savedBytes} bytes saved`,
        );
      }

      return `export const css = ${JSON.stringify(optimized.css)}; export default ${JSON.stringify(classes)};`;
    },
  };
}
