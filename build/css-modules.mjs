import fs from "node:fs/promises";
import path from "node:path";
import postcss from "postcss";
import { transform } from "lightningcss";
import { stylesPipeline, TOKENS_PATH, CORE_PATH, invalidateBaseCache } from "./styles.mjs";
import { deduplicateCSS } from "./css-deduplicate.mjs";

/**
 * Classes de estado dinâmicas manipuladas via JavaScript em tempo de execução
 * (ex: `.open`, `.active`, `.dragging`).
 *
 * Como essas classes são adicionadas/removidas diretamente no DOM pelos handlers
 * de integração sem passar pelo mapa de classes exportado pelo CSS Modules,
 * elas precisam manter seus nomes originais (sem hash) usando `:global(...)`.
 */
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

/** Captura seletores de classe CSS (ex: `.active`, `.block-node-bad`). */
const CLASS_SELECTOR_RE = /\.([a-zA-Z_][\w-]*)/g;

/** Alvo de compatibilidade mínima do Safari para transpilação (ex: CSS Nesting). */
const SAFARI_15_TARGET = { safari: 15 << 16 };

/** Padrão de nomenclatura para classes locais escopadas via CSS Modules. */
const CSS_MODULES_CONFIG = { pattern: "rodx_[local]_[hash]" };

/**
 * Plugin interno do PostCSS que envolve classes de estado conhecidas em `:global(...)`.
 *
 * Exemplo: `.card.active` -> `.card:global(.active)`
 * Assim, o `lightningcss` aplica hash apenas em `.card`, mantendo `.active` intacta.
 */
function globalStateClassesPlugin() {
  return {
    postcssPlugin: "global-state-classes",
    Rule(rule) {
      // Fast-path: ignora regras que não contêm seletores de classe (ex: tags ou IDs)
      if (!rule.selector.includes(".")) return;

      rule.selector = rule.selector.replace(CLASS_SELECTOR_RE, (match, name) =>
        STATE_CLASSES.has(name) ? `:global(${match})` : match,
      );
    },
  };
}

/**
 * Plugin Vite/Rollup para embutir (inline) CSS Modules e estilos de Shadow DOM
 * diretamente no bundle JavaScript.
 *
 * Motivação: Userscripts são distribuídos como um único arquivo `.user.js` e não
 * conseguem carregar arquivos `.css` externos (sidecar stylesheets) de forma nativa.
 *
 * Fluxo de transformação:
 * 1. Intercepta imports terminados em `.module.css` ou `.shadow.css` e cria um módulo
 *    virtual `.js` (`resolveId`).
 * 2. Processa o CSS via PostCSS: injeta design tokens, aplica `!important` (exceto
 *    em Shadow DOM) e protege classes de estado com `:global(...)` (`load`).
 * 3. Compila, transpila nesting, minifica e gera hashes de CSS Modules com `lightningcss`.
 * 4. Remove regras duplicadas com `deduplicateCSS` e exporta `{ css, default: classes }`.
 */
export function inlineCSSModules() {
  // Instancia os processadores PostCSS uma única vez no início do build para evitar
  // recriar a cadeia de plugins a cada arquivo CSS importado.
  const shadowProcessor = postcss(stylesPipeline({ scope: "shadow" }));
  const moduleProcessor = postcss([...stylesPipeline({ scope: "module" }), globalStateClassesPlugin()]);

  return {
    name: "userscripts-inline-css-modules",
    // Roda antes dos plugins padrão de CSS do Vite para impedir que ele tente
    // extrair um arquivo `.css` separado ou aplicar o pipeline padrão.
    enforce: "pre",

    /**
     * Transforma o caminho de imports `.module.css` e `.shadow.css` em um ID virtual
     * terminado em `.js` para que o bundler o trate como um módulo JavaScript comum.
     */
    resolveId(source, importer) {
      if (importer && (source.endsWith(".module.css") || source.endsWith(".shadow.css"))) {
        return path.resolve(path.dirname(importer), source) + ".js";
      }
    },

    /**
     * Hook disparado pelo Vite/Rollup em modo `--watch` quando um arquivo é modificado.
     * Limpa o cache da AST dos arquivos base (`tokens.css` e `core.css`) para que as
     * alterações reflitam imediatamente nos módulos recompilados.
     */
    watchChange(id) {
      if (id === TOKENS_PATH || id === CORE_PATH) {
        invalidateBaseCache();
      }
    },

    /**
     * Carrega o arquivo CSS real, executa o pipeline de transformação e retorna o
     * código JavaScript exportando a string CSS final e o mapa de classes.
     */
    load: {
      filter: { id: /\.(?:module|shadow)\.css\.js$/ },
      async handler(id) {
        if (!id.endsWith(".module.css.js") && !id.endsWith(".shadow.css.js")) return;

        // Remove o sufixo virtual `.js` para obter o caminho real do arquivo `.css` no disco
        const cssPath = id.slice(0, -3);

        // Registra o arquivo atual e os arquivos compartilhados do design system no grafo
        // de dependências do watcher para garantir rebuilds incrementais corretos.
        this.addWatchFile(cssPath);
        this.addWatchFile(TOKENS_PATH);
        this.addWatchFile(CORE_PATH);

        const shadowScoped = cssPath.endsWith(".shadow.css");
        const rawCSS = await fs.readFile(cssPath, "utf8");
        const processor = shadowScoped ? shadowProcessor : moduleProcessor;

        // Passada única de PostCSS (injeção de base + !important + :global)
        const processed = await processor.process(rawCSS, { from: cssPath });

        // Arquivos `.shadow.css` são injetados dentro de um ShadowRoot, que já garante
        // isolamento de estilos nativo — não precisam de hash de classe nem `!important`.
        if (shadowScoped) {
          const result = transform({
            filename: cssPath,
            code: Buffer.from(processed.css),
            targets: SAFARI_15_TARGET,
            minify: true,
          });
          return `export const css = ${JSON.stringify(result.code.toString())}; export default {};`;
        }

        // Para `.module.css` (injetados no DOM da página host), gera classes com hash único
        // para evitar colisão com o CSS do site alvo e minifica via Rust (lightningcss).
        const result = transform({
          filename: cssPath,
          code: Buffer.from(processed.css),
          targets: SAFARI_15_TARGET,
          minify: true,
          cssModules: CSS_MODULES_CONFIG,
        });

        // Mapeia `{ nomeOriginal: "rodx_nomeOriginal_hash" }` para exportação default
        const classes = Object.fromEntries(
          Object.entries(result.exports || {}).map(([key, value]) => [key, value.name]),
        );

        // Segunda etapa de otimização: mescla regras idênticas não-adjacentes
        // (especialmente útil após a injeção dos estilos base compartilhados).
        const originalCSS = result.code.toString();

        // @INFO: removed because lightningcss already does it
        // const optimized = deduplicateCSS(originalCSS);
        // const savedBytes = Buffer.byteLength(originalCSS) - Buffer.byteLength(optimized.css);

        /*
        if (savedBytes > 0) {
          console.info(
            `[css-dedup] ${path.basename(cssPath)}: ${optimized.merged} merged rules, ${savedBytes} bytes saved`,
          );
        }
        */

        return `export const css = ${JSON.stringify(originalCSS)}; export default ${JSON.stringify(classes)};`;
      },
    },
  };
}
