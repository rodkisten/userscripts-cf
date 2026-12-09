import { compactVendorWhitespace } from "./vendor-compact.mjs";
/**
 * @fileoverview Empacotador de runtime por mundo de execução (`sandbox` e `page`).
 *
 * Responsabilidades:
 * 1. Gera um entrypoint virtual dinâmico contendo apenas os userscripts do mundo alvo
 *    e seleciona entre o runtime completo com React (`runtime-react.js`) ou o runtime
 *    leve em Vanilla JS (`runtime-vanilla.js`) via análise estática de features.
 * 2. Injeta `define` flags (`__ROD_FEATURE_*__`) e shims virtuais para permitir que o
 *    tree-shaking do Rolldown/Vite elimine subsistemas não utilizados (storage, menu, toaster).
 * 3. Audita em tempo de transformação todas as chamadas `createRoot` / `hydrateRoot` para
 *    garantir que apenas o proprietário definido em react-root-audit.mjs instancie React roots.
 * 4. Controla a concorrência de builds Vite/Rolldown para evitar saturação de CPU/memória.
 */

import path from "node:path";
import { availableParallelism } from "node:os";
import { performance } from "node:perf_hooks";
import { build } from "vite";

import { instrumentErrorsPlugin } from "./instrument-errors.mjs";
import { inspectReactRootCalls, ROOT_OWNER } from "./react-root-audit.mjs";
import { ansi } from "@rodkisten/uai/logger";
import { fmt } from "./format.mjs";

// ============================================================================
// // @TODO: Mover para build/runtime-plugins.mjs
// ============================================================================
const SOURCE_EXTENSIONS = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"]);
const REACT_ROOT_CALL_RE = /\b(?:createRoot|hydrateRoot)\b/;

// Regexes pré-compiladas para o resolveId (executado milhares de vezes por build)
const STORAGE_FEATURE_RE = /(?:^|\/)runtime\/modular\/features\/storage\.(?:js|ts)$/;
const MENU_FEATURE_RE = /(?:^|\/)runtime\/modular\/features\/menu\.(?:js|ts)$/;
const TOASTER_FEATURE_RE = /(?:^|\/)runtime\/modular\/features\/toaster\.(?:js|ts|tsx)$/;

const VIRTUAL_ENTRY_ID = "\0userscripts-cf-entry";
const VIRTUAL_SHIM_IDS = {
  storage: "\0userscripts-cf-storage-disabled",
  menu: "\0userscripts-cf-menu-disabled",
  toaster: "\0userscripts-cf-toaster-disabled",
};

const SHIM_CODE = {
  storage: `
    const unavailable = Object.freeze({
      create() {
        throw new Error("RodStorage capability was removed from this userscript bundle");
      },
    });
    export function createStorageFeature() {
      return unavailable;
    }
  `,
  menu: `
    export function createMenuFeature() {
      return undefined;
    }
  `,
  toaster: `
    export function createToasterFeature() {
      return undefined;
    }
  `,
};

// Cache compartilhado entre os múltiplos bundles do mesmo build para evitar
// re-parsear os mesmos arquivos de `src/` ao auditar chamadas `createRoot`.
const rootCallsCache = new Map();

/**
 * Plugin Vite que inspeciona arquivos de `src/` em busca de chamadas `createRoot`/`hydrateRoot`
 * para validar a propriedade única do React root no pós-build.
 */
function createRootAuditPlugin(root, rootCallsites) {
  const sourceDirectory = path.resolve(root, "src") + path.sep;

  return {
    name: "userscripts-react-root-ownership",
    enforce: "pre",
    transform(code, id) {
      const qIdx = id.indexOf("?");
      const cleanId = qIdx === -1 ? id : id.slice(0, qIdx);
      const absoluteId = path.resolve(cleanId);

      if (!absoluteId.startsWith(sourceDirectory)) return null;
      if (!SOURCE_EXTENSIONS.has(path.extname(absoluteId))) return null;
      if (!REACT_ROOT_CALL_RE.test(code) && !code.includes("react-dom/client")) return null;

      const relative = path.relative(root, absoluteId).split(path.sep).join("/");
      let calls = rootCallsCache.get(relative);
      if (!calls) {
        calls = inspectReactRootCalls(code, relative);
        rootCallsCache.set(relative, calls);
      }
      if (calls.length > 0) {
        rootCallsites.set(relative, calls);
      }
      return null;
    },
  };
}

/**
 * Resolve e carrega o entrypoint virtual gerado em memória para a combinação target + world.
 */
function createVirtualEntryPlugin(virtualID, entryCode) {
  return {
    name: "userscripts-cf-entry",
    resolveId(id) {
      return id.endsWith("userscripts-cf-entry") ? virtualID : null;
    },
    load(id) {
      return id === virtualID ? entryCode : null;
    },
  };
}

/**
 * Substitui subsistemas desativados (storage, menu, toaster) por stubs leves em tempo de
 * resolução de módulos, garantindo tree-shaking completo mesmo quando há referências indiretas.
 */
function createFeatureShimPlugin(featureDefines) {
  const disabledStorage = featureDefines.__ROD_FEATURE_STORAGE__ === "false";
  const disabledMenu = featureDefines.__ROD_FEATURE_MENU__ === "false";
  const disabledToaster = featureDefines.__ROD_FEATURE_TOASTER__ === "false";

  // Se todas as features estão habilitadas (ex: standalone), não precisa interceptar nada
  if (!disabledStorage && !disabledMenu && !disabledToaster) {
    return { name: "userscripts-cf-feature-shims" };
  }

  return {
    name: "userscripts-cf-feature-shims",
    enforce: "pre",
    resolveId(source) {
      // Fast-path: evita normalização e regex na esmagadora maioria dos imports
      if (!source.includes("features")) return null;

      const normalized = source.includes("\\") ? source.replaceAll("\\", "/") : source;

      if (disabledStorage && STORAGE_FEATURE_RE.test(normalized)) {
        return VIRTUAL_SHIM_IDS.storage;
      }
      if (disabledMenu && MENU_FEATURE_RE.test(normalized)) {
        return VIRTUAL_SHIM_IDS.menu;
      }
      if (disabledToaster && TOASTER_FEATURE_RE.test(normalized)) {
        return VIRTUAL_SHIM_IDS.toaster;
      }

      return null;
    },
    load(id) {
      if (id === VIRTUAL_SHIM_IDS.storage) return SHIM_CODE.storage;
      if (id === VIRTUAL_SHIM_IDS.menu) return SHIM_CODE.menu;
      if (id === VIRTUAL_SHIM_IDS.toaster) return SHIM_CODE.toaster;
      return null;
    },
  };
}

// ============================================================================
// // @TODO: Mover para build/runtime-codegen.mjs
// ============================================================================
/**
 * Determina se o bundle precisa carregar o runtime completo com React (`runtime-react.js`)
 * ou pode usar o runtime leve sem React (`runtime-vanilla.js`).
 */
function needsReactRuntime(options) {
  const used = new Set(options.features || []);
  const paths = new Set(options.paths || []);
  const fullRuntime = Boolean(
    options.dynamic ||
    options.dock ||
    options.fullRuntime ||
    !Array.isArray(options.features) ||
    !Array.isArray(options.paths),
  );
  if (fullRuntime) return true;
  if (used.has("menu") || used.has("toaster") || used.has("toast")) return true;
  if (!used.has("ui")) return false;

  const uiPaths = [...paths].filter(
    (capabilityPath) => capabilityPath === "ui" || capabilityPath.startsWith("ui."),
  );
  if (!uiPaths.length || uiPaths.includes("ui")) return true;
  return uiPaths.some(
    (capabilityPath) => capabilityPath === "ui.mountReact" || capabilityPath.startsWith("ui.mountReact."),
  );
}

/**
 * Gera o código-fonte do módulo virtual de entrada que importa os userscripts selecionados,
 * inicializa o runtime apropriado e, quando habilitado, acopla o painel global `RodDock`.
 */
function buildVirtualEntryCode(root, definitions, options) {
  const imports = new Array(definitions.length);
  const entries = new Array(definitions.length);

  for (let i = 0; i < definitions.length; i++) {
    const item = definitions[i];
    const resolvedEntry = JSON.stringify(path.resolve(root, item.entry));
    // Experimental: defer module evaluation until runtime route reconciliation.
    if ((process.env.ROD_LAZY_STANDALONE === "1" || process.argv.includes("--lazy-standalone")) && definitions.length > 1) {
      imports[i] = "";
      entries[i] = `{...${JSON.stringify(item)}, module: { async init(ctx) { const loaded = await import(${resolvedEntry}); if (ctx.signal.aborted) return; return loaded.default.init(ctx); } }}`;
    } else {
      imports[i] = `import module${i} from ${resolvedEntry};`;
      entries[i] = `{...${JSON.stringify(item)}, module: module${i}}`;
    }
  }

  const dockImport = options.dock
    ? `import { installRodDock } from ${JSON.stringify(path.join(root, "src/runtime/react-ui/rod-dock.tsx"))};\n       import { collectDockModules } from ${JSON.stringify(path.join(root, "src/runtime/dock-host.ts"))};`
    : "";

  const previewNumber = Number(process.env.PR_NUMBER || process.env.GITHUB_PR_NUMBER);
  const dockLabel = Number.isSafeInteger(previewNumber) && previewNumber > 0 ? String(previewNumber) : "R";
  const dockBoot = options.dock
    ? `const dock = installRodDock({ runtimeBootMs: performance.now() - runtimeBootStart, modules: pendingDockModules(), scripts: ${JSON.stringify(options.catalog || definitions)}, label: ${JSON.stringify(dockLabel)}, mountSharedReact: api.mountSharedReact });
       const disposeRuntime = api.dispose.bind(api);
       api.dispose = async () => { dock.dispose(); await disposeRuntime(); };`
    : "";

  const runtimeImport = JSON.stringify(
    path.join(root, needsReactRuntime(options) ? "src/core/runtime-react.js" : "src/core/runtime-vanilla.js"),
  );

  return `${imports.join("\n")}
    ${dockImport}
    import {createRuntime} from ${runtimeImport};
    export function boot(bridge) {
      ${options.dock ? "const pendingDockModules = collectDockModules(document);" : ""}
      ${options.dock ? "const runtimeBootStart = performance.now();" : ""}
      let api;
      try {
        api = createRuntime([${entries.join(",")}], bridge, window, ${JSON.stringify(options.release || null)});
      } catch (error) {
        ${options.dock ? "pendingDockModules();" : ""}
        throw error;
      }
      ${dockBoot}
      return api;
    }
  `;
}

/**
 * Calcula as constantes de compilação (`define`) usadas para eliminar dead-code de
 * capabilities não utilizadas pelo conjunto de scripts do bundle.
 */
function resolveFeatureDefines(options) {
  // Um acesso dinâmico `ctx[key]` exige preservar todo o runtime. O instalador
  // O Dock exige React, mas não torna todas as outras capabilities obrigatórias.
  // Standalone e o host dedicado preservam o runtime completo.
  const used = new Set(options.features || []);
  const fullRuntime = Boolean(
    options.dynamic || (options.fullRuntime ?? options.dock) || !Array.isArray(options.features),
  );
  const enabled = (feature) => fullRuntime || used.has(feature);

  const clipboard = enabled("clipboard");
  const toaster = enabled("toaster") || enabled("toast");
  const react = needsReactRuntime(options);

  return {
    __ROD_FEATURE_REACT__: JSON.stringify(react),
    __ROD_FEATURE_MENU__: JSON.stringify(enabled("menu") || clipboard),
    __ROD_FEATURE_TOASTER__: JSON.stringify(toaster),
    __ROD_FEATURE_QUERY__: JSON.stringify(enabled("query")),
    __ROD_FEATURE_STORAGE__: JSON.stringify(enabled("storage") || enabled("db")),
    __ROD_FEATURE_CLIPBOARD__: JSON.stringify(clipboard),
    __ROD_FEATURE_GM__: JSON.stringify(enabled("gm")),
    __ROD_FEATURE_DOM__: JSON.stringify(enabled("dom")),
    __ROD_FEATURE_UI__: JSON.stringify(enabled("ui")),
    __ROD_FEATURE_CSS__: JSON.stringify(enabled("css")),
    __ROD_FEATURE_HTTP__: JSON.stringify(
      enabled("http") || enabled("interceptRequest") || enabled("interceptResponse"),
    ),
  };
}

// ============================================================================
// // @TODO: Mover para build/runtime-validator.mjs
// ============================================================================
/**
 * Garante que o output do Vite/Rolldown consiste em exatamente 1 chunk JS autocontido
 * (sem code-splitting nem assets externos, que não funcionam em userscripts).
 */
function validateSingleChunkOutput(output) {
  const chunks = [];
  const cssAssets = [];
  let totalAssets = 0;

  for (let i = 0; i < output.length; i++) {
    const item = output[i];
    if (item.type === "chunk") {
      chunks.push(item);
    } else if (item.type === "asset") {
      if ((process.env.ROD_VENDOR_ATTRIBUTION === "1" || process.env.ROD_VENDOR_COMPACT === "1") && item.fileName.endsWith(".js.map")) continue;
      totalAssets++;
      if (item.fileName.endsWith(".css")) {
        cssAssets.push(item);
      }
    }
  }

  if (chunks.length !== 1 || totalAssets !== cssAssets.length) {
    const unexpected = output.map((item) => ({
      type: item.type,
      fileName: item.fileName,
      bytes:
        item.type === "asset" ? Buffer.byteLength(item.source || "") : Buffer.byteLength(item.code || ""),
      imports: item.type === "chunk" ? item.imports : undefined,
      dynamicImports: item.type === "chunk" ? item.dynamicImports : undefined,
    }));
    throw new Error(
      `Userscript must be one self-contained JS chunk without CSS/assets. Output: ${JSON.stringify(unexpected, null, 2)}`,
    );
  }

  return { chunk: chunks[0], cssAssets };
}

/**
 * Valida a invariante arquitetural de React roots:
 * - Mundos com React devem conter exatamente 1 chamada do proprietário compartilhado.
 * - Mundos Vanilla não podem reter nenhum root nem o módulo proprietário.
 */
function validateAndAuditReactRoots(rootCallsites, chunkModules, expectReact) {
  const EXPECTED_OWNER = ROOT_OWNER;
  const runtimeOwnerCalls = [];
  const unexpectedRootCalls = [];

  for (const [filename, calls] of rootCallsites.entries()) {
    for (let i = 0; i < calls.length; i++) {
      const entry = { ...calls[i], filename };
      if (filename === EXPECTED_OWNER) {
        runtimeOwnerCalls.push(entry);
      } else {
        unexpectedRootCalls.push(entry);
      }
    }
  }

  const includedRootModules = [];
  for (const id of Object.keys(chunkModules || {})) {
    const qIdx = id.indexOf("?");
    const clean = (qIdx === -1 ? id : id.slice(0, qIdx)).replaceAll("\\", "/");
    if (clean.endsWith(`/${EXPECTED_OWNER}`)) {
      includedRootModules.push(id);
    }
  }

  if (expectReact) {
    if (
      runtimeOwnerCalls.length !== 1 ||
      unexpectedRootCalls.length > 0 ||
      includedRootModules.length !== 1
    ) {
      throw new Error(
        `[React root ownership] React execution world must include exactly one root from ${EXPECTED_OWNER}. ` +
          JSON.stringify({ runtimeOwnerCalls, unexpectedRootCalls, includedRootModules }),
      );
    }
    return { roots: 1, owner: EXPECTED_OWNER };
  }

  if (runtimeOwnerCalls.length > 0 || unexpectedRootCalls.length > 0 || includedRootModules.length > 0) {
    throw new Error(
      "[React root ownership] Vanilla execution world unexpectedly retained a React root. " +
        JSON.stringify({ runtimeOwnerCalls, unexpectedRootCalls, includedRootModules }),
    );
  }
  return { roots: 0, owner: null };
}

/**
 * Coleta estatísticas de tamanho renderizado por módulo para o relatório de auditoria pós-build.
 */
function emitBundleStats(root, chunk, featureDefines, reactRootAudit, onBundleStats) {
  const rawEntries = Object.entries(chunk.modules || {});
  const modules = new Array(rawEntries.length);
  let totalRenderedModuleBytes = 0;

  for (let i = 0; i < rawEntries.length; i++) {
    const [rawId, info] = rawEntries[i];
    const renderedBytes = info.renderedLength ?? 0;
    modules[i] = {
      id: path.isAbsolute(rawId) ? path.relative(root, rawId).split(path.sep).join("/") : rawId,
      renderedBytes,
      originalBytes: info.originalLength ?? 0,
      removedExportsCount: info.removedExports?.length ?? 0,
    };

    if (renderedBytes > 0) {
      totalRenderedModuleBytes += renderedBytes;
    }
  }

  // Ordena uma única vez e deriva `includedModules` preservando a ordem
  modules.sort((a, b) => b.renderedBytes - a.renderedBytes || a.id.localeCompare(b.id));
  const includedModules = modules.filter((m) => m.renderedBytes > 0);

  const parsedDefines = {};
  for (const [key, value] of Object.entries(featureDefines)) {
    parsedDefines[key] = value === "true";
  }

  onBundleStats({
    reactRootAudit,
    bytes: Buffer.byteLength(chunk.code),
    modules,
    totalRenderedModuleBytes,
    includedModuleCount: includedModules.length,
    topModules: includedModules.slice(0, 20),
    vendorAttribution: {
      renderedBytes: includedModules.filter((module) => /(?:^|\/)node_modules\//.test(module.id))
        .reduce((sum, module) => sum + module.renderedBytes, 0),
      mappedSources: chunk.map?.sources?.length ?? 0,
      vendorSources: (chunk.map?.sources ?? []).filter((source) =>
        /(?:^|\/)node_modules\//.test(source.replaceAll("\\", "/"))).length,
    },
    dockAudit: {
      hostIncluded: includedModules.some((module) => /(?:^|\/)runtime\/react-ui\/rod-dock\.[jt]sx?$/.test(module.id)),
      hostModules: includedModules.filter((module) => /(?:^|\/)runtime\/react-ui\/(?:rod-dock|dock-primitives|diagnostic-workbench|source-inspector)\.[jt]sx?$/.test(module.id)),
      registryIncluded: includedModules.some((module) => /(?:^|\/)runtime\/dock-host\.[jt]s$/.test(module.id)),
    },
    featureDefines: parsedDefines,
  });
}

// ============================================================================
// ORQUESTRADOR PRINCIPAL (build/bundle-runtime.mjs)
// ============================================================================
// Limita a quantidade de bundlers Vite/Rolldown ativos simultaneamente para evitar
// contenção de CPU/memória quando `compileTarget` dispara sandbox + page em paralelo.
const BUILD_CONCURRENCY = Math.max(
  1,
  Math.min(8, Number(process.env.USERSCRIPTS_BUILD_CONCURRENCY) || availableParallelism() || 2),
);
let activeBuilds = 0;
const buildQueue = [];

function acquireBuildSlot() {
  if (activeBuilds < BUILD_CONCURRENCY) {
    activeBuilds++;
    return Promise.resolve();
  }
  return new Promise((resolve) => buildQueue.push(resolve));
}

function releaseBuildSlot() {
  const next = buildQueue.shift();
  if (next) next();
  else activeBuilds--;
}

/**
 * Executa o build Vite/Rolldown para um subconjunto de definições pertencentes ao mesmo
 * mundo (`sandbox` ou `page`) e retorna o código JS autocontido pronto para instalação.
 */
export async function bundleRuntime(root, definitions, options = {}) {
  const t0 = performance.now();
  const rootCallsites = new Map();

  const entryCode = buildVirtualEntryCode(root, definitions, options);
  const featureDefines = resolveFeatureDefines(options);

  await acquireBuildSlot();
  let result;
  try {
    result = await build({
      root,
      configFile: path.join(root, "vite.config.js"),
      logLevel: "warn",
      define: featureDefines,
      plugins: [
        createRootAuditPlugin(root, rootCallsites),
        createFeatureShimPlugin(featureDefines),
        instrumentErrorsPlugin(root),
        createVirtualEntryPlugin(VIRTUAL_ENTRY_ID, entryCode),
      ],
      build: {
        write: false,
        sourcemap: (process.env.ROD_VENDOR_ATTRIBUTION === "1" || process.env.ROD_VENDOR_COMPACT === "1") ? "hidden" : false,
        lib: { entry: "userscripts-cf-entry" },
        ...(options.vendorPlan
          ? {
              rollupOptions: {
                external: options.vendorPlan.external,
                output: { globals: options.vendorPlan.globals },
              },
            }
          : {}),
      },
    });
  } finally {
    releaseBuildSlot();
  }

  const output = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output);
  const { chunk, cssAssets } = validateSingleChunkOutput(output);
  // The TypeScript compiler belongs to the build toolchain, never to a browser userscript.
  // Keep Prettier's TypeScript parser: it is a separate browser-compatible package.
  const bundledCompiler = Object.keys(chunk.modules || {}).filter((id) =>
    /(?:^|\/)node_modules\/(?:\.pnpm\/typescript@[^/]+\/node_modules\/)?typescript\/(?:lib\/)?(?:typescript|tsserver)(?:\.js|\.mjs)?$/.test(
      id.replaceAll("\\", "/"),
    ),
  );
  if (bundledCompiler.length)
    throw new Error(
      "[Bundle budget] TypeScript compiler is not allowed in userscripts: " + bundledCompiler.join(", "),
    );
  options.vendorPlan?.assertNoEditorOverlap(
    Object.keys(chunk.modules || {}).filter((id) => (chunk.modules[id].renderedLength ?? 0) > 0),
  );
  options.vendorPlan?.assertNoReactOverlap(
    Object.keys(chunk.modules || {}).filter((id) => (chunk.modules[id].renderedLength ?? 0) > 0),
  );
  const reactRootAudit = validateAndAuditReactRoots(
    rootCallsites,
    chunk.modules,
    featureDefines.__ROD_FEATURE_REACT__ === "true",
  );

  // Enforce Dock ownership even when no audit callback is registered.
  const retainedDockHosts = Object.entries(chunk.modules || {}).filter(
    ([id, info]) =>
      (info.renderedLength ?? 0) > 0 &&
      /(?:^|\/)runtime\/react-ui\/rod-dock\.[jt]sx?$/.test(id.replaceAll("\\", "/").split("?")[0]),
  );
  if (!options.dock && retainedDockHosts.length > 0) {
    throw new Error("[Dock ownership] Headless runtime retained the visual Dock host");
  }

  if (typeof options.onBundleStats === "function") {
    emitBundleStats(root, chunk, featureDefines, reactRootAudit, options.onBundleStats);
  }

  let cssPrelude = "";
  if (cssAssets.length > 0) {
    const cssText = cssAssets.map((item) => String(item.source || "")).join("\n");
    if (cssText) {
      cssPrelude =
        '(()=>{const s=document.createElement("style");s.textContent=' +
        JSON.stringify(cssText) +
        ";(document.head||document.documentElement).append(s)})();\n";
    }
  }

  // compileTarget formata o userscript montado uma única vez por target.
  // Pular o Prettier aqui evita ~24 parses multi-MB por build completo.
  // Preserve the bundler's original string escapes across userscript manager injection.
  let runtimeCode = chunk.code;
  if (process.env.ROD_VENDOR_COMPACT === "1") {
    const compacted = compactVendorWhitespace(runtimeCode, chunk.map);
    runtimeCode = compacted.code;
    console.info("VENDOR_COMPACT", JSON.stringify({ edits: compacted.edits, savedBytes: compacted.savedBytes, attribution: compacted.attribution, mappedSources: chunk.map?.sources?.length ?? 0 }));
  }
  let bundled = cssPrelude + runtimeCode;

  if (options.log) {
    const label = options.release?.id ? `${options.release.id}` : `${definitions.length} module(s)`;
    options.log.info(
      `bundled ${ansi.bold(label)}`,
      `${fmt.bytes(Buffer.byteLength(bundled))} · ${fmt.duration(performance.now() - t0)}`,
    );
  }

  return bundled;
}
