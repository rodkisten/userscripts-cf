/**
 * @fileoverview Orquestrador principal do pipeline de build dos userscripts (`userscripts-cf`).
 *
 * Responsabilidades do pipeline:
 * 1. **Validação (Step 1):** Verifica semver do `package.json`, URL HTTPS de distribuição,
 *    padrões `@match`/`@exclude` e propriedade única de `ReactDOM.createRoot`.
 * 2. **Análise de Grafo (Step 2):** Mapeia dependências estáticas/dinâmicas e features usadas
 *    por cada módulo antes de empacotar.
 * 3. **Compilação & Empacotamento (Step 3):** Gera bundles isolados por mundo (`sandbox` e `page`),
 *    injeta metadados `==UserScript==`, gera arquivo legível (`.js`) e final (`.user.js`),
 *    calcula métricas de compressão (Gzip/Brotli) e hashes SHA-256.
 *    - Suporta builds seletivos (`--targets=id1,id2`) e builds distribuídos em matriz CI
 *      (`--fragment` nos workers paralelos + `--merge` no job agregador).
 * 4. **Auditorias Pós-Build (Step 4):** Gera `manifest.json`, `versions.json` e relatórios de
 *    footprint de CSS, React roots e editores (CodeMirror/Lezer/Acorn).
 * 5. **Integridade (Step 5):** Executa auditoria de eventos e gera o arquivo `SHA256SUMS`.
 */

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { brotliCompress, constants as zlibConstants, gzip } from "node:zlib";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { performance } from "node:perf_hooks";
import { Script } from "node:vm";
import { AgentReporter } from "@rodkisten/uai/logger";
import { fmt } from "./format.mjs";

import { stripBuildComments } from "./strip-comments.mjs";
import definitions from "./userscript-manifests.mjs";
import distribution from "../distribution.config.js";
import { matchURL } from "../src/core/match.ts";
import { pageBridge, install } from "./bridge.js";
import { installSandbox } from "./contexts.js";
import { bundleRuntime } from "./bundle-runtime.mjs";
import { dockWorld } from "./dock-world.mjs";
import { createVendorPlan, publishVendors } from "./vendor.mjs";
import { vendorCacheMetrics } from "./vendor-minify.mjs";
import { diagnosticPrelude } from "./diagnostics.mjs";
import { analyzeRuntimeGraph } from "./runtime-graph.mjs";
import { packageIcon } from "./package-icons.mjs";
import { analyzeClassReferences } from "./class-references.mjs";
import { auditReactRootOwnership } from "./react-root-audit.mjs";
import { bundleInventory, loadVersionRegistry, versionForTarget } from "./version-registry.mjs";

const execFileAsync = promisify(execFile);
const gzipAsync = promisify(gzip);
const brotliAsync = promisify(brotliCompress);

// Regexes pré-compiladas no escopo do módulo para evitar realocação em loops
const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const TARGET_ID_RE = /^[a-z][a-z0-9-]*$/;
const JS_EXT_RE = /\.jsx?$/;

// Nível de Brotli configurável: qualidade 11 em CI/release (máxima compressão) e
// qualidade 6 em builds locais (~10x mais rápido na thread pool libuv).
const BROTLI_QUALITY = Number(process.env.ROD_BROTLI_QUALITY ?? (process.env.CI ? 11 : 6));

// ============================================================================
// // @TODO: Mover para build/vitest-reporter.mjs
// ============================================================================
export { isCI } from "@rodkisten/uai/logger";
export { AgentReporter as BuildReporter } from "@rodkisten/uai/logger";

export { fmt } from "./format.mjs";

function reportTable(log, title, rows) {
  if (!rows.length) return;
  log.info(title);
  log.table(rows.map((row, index) => [String(index + 1), JSON.stringify(row)]));
}

// ============================================================================
// // @TODO: Mover para build/validate-config.mjs
// ============================================================================
/**
 * Valida a configuração global e as definições de todos os userscripts antes de iniciar o build:
 * - Versão do `package.json` no formato `x.y.z`.
 * - URL base estritamente HTTPS, sem credenciais, querystring ou hash.
 * - IDs únicos em kebab-case, padrões de URL válidos e existência real dos arquivos de entry.
 */
export async function validateConfiguration(root, defs, dist, pkgVersion) {
  if (!SEMVER_RE.test(pkgVersion)) {
    throw new Error("Use a stable x.y.z release version");
  }

  const cleanBaseURL = dist.baseURL.replace(/\/+$/, "");
  const parsedURL = new URL(cleanBaseURL);
  if (
    parsedURL.protocol !== "https:" ||
    parsedURL.username ||
    parsedURL.password ||
    parsedURL.search ||
    parsedURL.hash
  ) {
    throw new Error("Distribution URL must use HTTPS without credentials, query or hash");
  }

  const ids = new Set();
  const rootPrefix = root + path.sep;

  await Promise.all(
    defs.map(async (definition) => {
      if (!TARGET_ID_RE.test(definition.id) || ids.has(definition.id)) {
        throw new Error(`Invalid or duplicate userscript id: ${definition.id}`);
      }
      ids.add(definition.id);

      if (!definition.matches?.length) {
        throw new Error(`Missing URL patterns: ${definition.id}`);
      }

      const patterns = [...definition.matches, ...(definition.exclude || [])];
      for (let i = 0; i < patterns.length; i++) {
        matchURL(patterns[i], "https://example.com/");
      }

      const entry = path.resolve(root, definition.entry);
      if (!entry.startsWith(rootPrefix)) {
        throw new Error(`Entry outside project: ${definition.entry}`);
      }

      const candidates = [entry];
      if (JS_EXT_RE.test(entry)) {
        const stem = entry.replace(JS_EXT_RE, "");
        candidates.push(`${stem}.ts`, `${stem}.tsx`, `${stem}.jsx`);
      }

      const checks = await Promise.all(
        candidates.map(async (candidate) => {
          try {
            return (await fs.stat(candidate)).isFile();
          } catch (error) {
            if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
            throw error;
          }
        }),
      );

      if (!checks.some(Boolean)) {
        throw new Error(`Userscript entry not found: ${definition.entry}`);
      }
    }),
  );

  return cleanBaseURL;
}

// ============================================================================
// // @TODO: Mover para build/metadata-generator.mjs
// ============================================================================
/**
 * Gera o cabeçalho padrão `==UserScript==` unindo permissões (`@grant`), dependências
 * externas (`@require`), domínios liberados (`@connect`) e rotas de todos os módulos do target.
 */
export function buildUserscriptMetadata(target, baseURL, patterns, exclusions, vendorURLs = []) {
  const grants = new Set([
    "GM_getValue",
    "GM_setValue",
    "GM_deleteValue",
    "GM_info",
    "GM_xmlhttpRequest",
    "GM.xmlHttpRequest",
  ]);
  const requires = new Set(vendorURLs);
  const connects = new Set(["manage.migos.club"]);

  for (const item of target.definitions) {
    if (item.grants) for (const g of item.grants) grants.add(g);
    if (item.requires) for (const r of item.requires) requires.add(r);
    if (item.connect) for (const c of item.connect) connects.add(c);
  }

  const description =
    target.id === "standalone"
      ? "Instalador único: todos os módulos com roteamento e configuração por site."
      : "Vite IIFE; roteamento SPA e storage GM isolado por módulo.";

  const lines = [
    "// ==UserScript==",
    `// @name         ${target.name}`,
    `// @namespace    ${target.namespace || "https://rod.migos.club/userscripts-cf"}`,
    `// @version      ${target.version}`,
    `// @icon         ${baseURL}/icons/${target.id}.svg`,
    `// @updateURL    ${baseURL}/${target.id}.meta.js`,
    `// @downloadURL  ${baseURL}/${target.id}.user.js`,
    `// @description  ${description}`,
  ];

  for (const p of patterns) lines.push(`// @match        ${p}`);
  for (const e of exclusions) lines.push(`// @exclude      ${e}`);

  lines.push("// @run-at       document-start", "// @noframes");

  for (const g of grants) lines.push(`// @grant        ${g}`);
  for (const r of requires) lines.push(`// @require      ${r}`);
  for (const c of connects) lines.push(`// @connect      ${c}`);

  lines.push("// ==/UserScript==");
  return lines.join("\n");
}

// ============================================================================
// // @TODO: Mover para build/icon-resolver.mjs
// ============================================================================
/**
 * Carrega o ícone SVG do target em `assets/icons/<id>.svg` ou gera um automaticamente
 * caso ainda não exista no repositório.
 */
export async function resolveTargetIcon(root, iconSourceDir, target, log) {
  const iconFile = path.join(iconSourceDir, `${target.id}.svg`);
  try {
    const svg = await fs.readFile(iconFile, "utf8");
    return { svg };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const iconSpec = target.definitions.length === 1 ? target.definitions[0].icon : undefined;
    const icon = await packageIcon({
      name: target.name,
      category: target.definitions[0]?.tags?.[0] || target.id,
      spec: iconSpec,
    });
    await fs.mkdir(iconSourceDir, { recursive: true });
    await fs.writeFile(iconFile, icon.svg);
    log.info("Created icon source", path.relative(root, iconFile));
    return icon;
  }
}

// ============================================================================
// // @TODO: Mover para build/target-bundler.mjs
// ============================================================================
/**
 * Compila um target completo (individual, `standalone` ou `unified`):
 * 1. Empacota separadamente os módulos de cada mundo de execução (`sandbox` vs `page`).
 * 2. Envolve cada estágio em blocos `try/catch` isolados conectados ao diagnóstico global.
 * 3. Gera a versão formatada de debug (`.js`), a versão IIFE final (`.user.js`), o arquivo
 *    de metadados para auto-update (`.meta.js`) e o ícone `.svg`.
 * 4. Calcula tamanhos comprimidos (Gzip/Brotli), referências de classes CSS e hashes SHA-256.
 */
export async function compileTarget(target, context) {
  const { root, out, iconSource, baseURL, registry, catalog, runtimeFeatureAudit, log } = context;
  const targetStart = performance.now();
  // Opt in until the Safari @require compatibility probe passes.
  const vendorPlan =
    process.env.ROD_VENDOR === "1"
      ? createVendorPlan({
          editor: process.env.ROD_VENDOR_EDITOR === "1",
          react: process.env.ROD_VENDOR_REACT === "1",
          utilities: process.env.ROD_VENDOR_UTILITIES === "1",
        })
      : undefined;

  // Compila em paralelo o runtime isolado (sandbox) e o runtime injetado no contexto da página (page)
  const ownsDock = target.id === "standalone" || target.id === "rod-dock";
  const dockOwnerWorld = ownsDock ? dockWorld(target.definitions) : null;
  let embeddedVendors = [];
  const worldInstallers = await Promise.all(
    ["sandbox", "page"].map(async (world) => {
      const selected = target.definitions.filter((item) => (item.world || "page") === world);
      if (!selected.length) return null;

      const features = [...new Set(selected.flatMap(({ id }) => runtimeFeatureAudit.scripts[id].features))];
      const paths = [...new Set(selected.flatMap(({ id }) => runtimeFeatureAudit.scripts[id].paths || []))];
      const dynamic = selected.some(({ id }) => runtimeFeatureAudit.scripts[id].dynamic);

      const pageVendorPlan =
        world === "page" && process.env.ROD_VENDOR_PAGE === "1"
          ? createVendorPlan({
              editor: true,
              react: process.env.ROD_VENDOR_REACT === "1",
              utilities: process.env.ROD_VENDOR_UTILITIES === "1",
            })
          : undefined;
      const runtime = await bundleRuntime(root, selected, {
        dock: world === dockOwnerWorld,
        fullRuntime: (target.id === "standalone" || target.id === "rod-dock") && world === dockOwnerWorld,
        release: { id: target.id, version: target.version, manifestURL: `${baseURL}/manifest.json` },
        catalog,
        world,
        vendorPlan: world === "sandbox" ? vendorPlan : pageVendorPlan,
        features,
        paths,
        dynamic,
        onBundleStats: (stats) => {
          runtimeFeatureAudit.bundles[`${target.id}:${world}`] = stats;
        },
      });

      if (world === "sandbox") {
        return `(${installSandbox.toString()})(function sandboxRuntime() { ${runtime}; return UserscriptsCF; }, ${JSON.stringify(target.id)});`;
      }
      // Keep the vendor in the same realm as its consumer, without remote evaluation.
      const pageVendors = pageVendorPlan
        ? await publishVendors(root, out, baseURL, pageVendorPlan)
        : { manifest: [] };
      embeddedVendors = pageVendors.manifest;
      const vendorPrelude = (
        await Promise.all(
          pageVendors.manifest.map(async (artifact) => {
            const code = await fs.readFile(path.join(out, "vendor", artifact.file), "utf8");
            if (createHash("sha256").update(code).digest("hex") !== artifact.sha256)
              throw new Error("Page vendor integrity mismatch: " + artifact.file);
            return code;
          }),
        )
      ).join("\n;\n");
      const factorySource = `function pageRuntime() {\n${vendorPrelude}\n;\n${runtime}\n; return UserscriptsCF;\n}`;
      // Validate the actual page payload, not only the outer userscript wrapper.
      new Script(`(${factorySource})`, { filename: `${target.id}.page.js` });
      new Script(`(${pageBridge.toString()})`, { filename: `${target.id}.bridge.js` });
      return `(${install.toString()})(${JSON.stringify(factorySource)}, ${JSON.stringify(pageBridge.toString())}, ${JSON.stringify(selected.map((item) => item.id))}, ${JSON.stringify(target.id)});`;
    }),
  );

  const installers = worldInstallers.filter(Boolean);
  const patterns = [...new Set(target.definitions.flatMap((item) => item.matches))];
  const exclusions = target.definitions.length === 1 ? target.definitions[0].exclude || [] : [];

  // Isola o prelúdio de diagnóstico e cada instalador em seu próprio try/catch para que
  // uma falha em um mundo não impeça a inicialização do outro.
  const diagnosticSource = `(${diagnosticPrelude.toString()})(${JSON.stringify(target.id)}, ${JSON.stringify(target.version)}, ${JSON.stringify(target.definitions.map(({ id }) => id))});`;
  const guarded = [diagnosticSource, ...installers].map((source, index) => {
    const stage = index === 0 ? "diagnostics" : `installer-${index}`;
    return `try { ${source} } catch (error) { try { window.__rodScriptDiagnosticsV1?.capture?.(error, ${JSON.stringify(stage)}, ${JSON.stringify(target.id)}); } catch {} try { console.error("[Userscripts CF]", ${JSON.stringify(stage)}, error); } catch {} }`;
  });

  const generatedCode = guarded.join("\n\n");
  let rawCode;
  try {
    rawCode = stripBuildComments(generatedCode);
  } catch (error) {
    const line = error.loc?.line;
    const context = line
      ? generatedCode
          .split("\n")
          .slice(Math.max(0, line - 3), line + 2)
          .map((source, index) => `${Math.max(1, line - 2) + index}: ${source.slice(0, 240)}`)
          .join("\n")
      : "";
    throw new Error(`Generated bundle parse failed for ${target.id}: ${error.message}\n${context}`, {
      cause: error,
    });
  }

  // Envolve diretamente em IIFE sem subir uma instância completa do Vite/Rolldown apenas
  // para encapsular a string (elimina overhead de configuração e bundling redundante).
  const iifeBody = `var UserscriptsCFBundle = (function() {\n"use strict";\n${rawCode}\n})();`;

  new Script(iifeBody, { filename: `${target.id}.user.js` });
  log.pass("JavaScript syntax", target.id);

  const iconPromise = resolveTargetIcon(root, iconSource, target, log);

  // Keep the bundler's module formatting; whole-bundle Prettier expands vendor code.
  const debugPromise = Promise.resolve(rawCode);

  const vendors = vendorPlan
    ? await publishVendors(root, out, baseURL, vendorPlan)
    : { urls: [], manifest: [] };
  const vendorURLs = vendors.urls;
  if (vendorPlan) {
    await fs.mkdir(path.join(out, "vendor"), { recursive: true });
    await fs.writeFile(
      path.join(out, "vendor", `${target.id}.manifest.json`),
      JSON.stringify({ schema: 1, target: target.id, vendors: vendors.manifest }, null, 2) + "\n",
    );
  }
  const metadata = buildUserscriptMetadata(target, baseURL, patterns, exclusions, vendorURLs);
  const debugFile = `${target.id}.js`;

  const [icon, formattedBody] = await Promise.all([iconPromise, debugPromise]);
  const normalizedBody = formattedBody.endsWith("\n") ? formattedBody : `${formattedBody}\n`;

  const inventory = bundleInventory(
    target,
    registry,
    process.env.GITHUB_SHA || process.env.CF_PAGES_COMMIT_SHA,
  );
  const postManifest = inventory ? `\n\n${inventory}` : "";
  const finalSource = `${metadata}${postManifest}\n\n${iifeBody}\n`;
  const metaSource = `${metadata}${postManifest}\n`;

  const bodyBuffer = Buffer.from(normalizedBody, "utf8");
  const sourceBuffer = Buffer.from(finalSource, "utf8");
  const metaBuffer = Buffer.from(metaSource, "utf8");

  // Enforce the raw distribution budget, including metadata and escaped page payload.
  if (
    (target.id === "rodx-studio" || (target.id === "standalone" && vendorPlan)) &&
    sourceBuffer.byteLength >= 6_000_000
  ) {
    throw new Error(
      `[Bundle budget] ${target.id}: ${sourceBuffer.byteLength} bytes; expected less than 6000000`,
    );
  }

  const references = analyzeClassReferences(finalSource.slice(metadata.length));
  const compressionStart = performance.now();
  const [debugGzip, sourceGzip, sourceBrotli] = await Promise.all([
    gzipAsync(bodyBuffer, { level: 6 }),
    gzipAsync(sourceBuffer, { level: 9 }),
    brotliAsync(sourceBuffer, {
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY },
    }),
  ]);
  log.info("Compression metrics " + target.id, fmt.duration(performance.now() - compressionStart));

  // Embedded vendor source is already included in scriptBytes; never add it twice.
  const requireBytes = vendors.manifest.reduce((sum, vendor) => sum + vendor.bytes, 0);
  const embeddedBytes = embeddedVendors.reduce((sum, vendor) => sum + vendor.bytes, 0);
  const externalHashes = new Set(vendors.manifest.map((vendor) => vendor.sha256));
  const duplicateBytes = embeddedVendors
    .filter((vendor) => externalHashes.has(vendor.sha256))
    .reduce((sum, vendor) => sum + vendor.bytes, 0);
  const knownURLs = new Set(vendorURLs);
  const unmeasuredRequires = [...new Set(target.definitions.flatMap((item) => item.requires || []))].filter(
    (url) => !knownURLs.has(url),
  );
  const distributionBytes = {
    scriptBytes: sourceBuffer.byteLength,
    requireBytes,
    embeddedBytes,
    duplicateBytes,
    totalBytes: sourceBuffer.byteLength + requireBytes,
    unmeasuredRequires,
    complete: unmeasuredRequires.length === 0,
  };
  const auditEntry = {
    ...distributionBytes,
    debugBytes: bodyBuffer.byteLength,
    debugGzipBytes: debugGzip.byteLength,
    staticClasses: references.classes.length,
    dynamicReferences: references.dynamic.length,
    dynamicMethods: [...new Set(references.dynamic)].sort(),
    bytes: sourceBuffer.byteLength,
    gzipBytes: sourceGzip.byteLength,
    brotliBytes: sourceBrotli.byteLength,
  };

  const file = `${target.id}.user.js`;
  const metaFile = `${target.id}.meta.js`;

  // Escreve todos os artefatos do target em disco concorrentemente
  await Promise.all([
    fs.writeFile(path.join(out, debugFile), bodyBuffer),
    fs.writeFile(path.join(out, file), sourceBuffer),
    fs.writeFile(path.join(out, "icons", `${target.id}.svg`), icon.svg),
    fs.writeFile(path.join(out, metaFile), metaBuffer),
  ]);

  const sha256 = createHash("sha256").update(sourceBuffer).digest("hex");
  const metaSha256 = createHash("sha256").update(metaBuffer).digest("hex");
  const elapsed = performance.now() - targetStart;

  log.pass(
    file,
    `${fmt.bytes(sourceBuffer.byteLength)} · gzip ${fmt.bytes(auditEntry.gzipBytes)} · br ${fmt.bytes(auditEntry.brotliBytes)} · ${fmt.duration(elapsed)}`,
  );

  return {
    targetId: target.id,
    auditEntry,
    manifestEntry: {
      id: target.id,
      name: target.name,
      description:
        target.id === "standalone"
          ? "Todos os módulos em uma instalação"
          : "Userscript independente com atualizações automáticas",
      file,
      debugFile,
      metaFile,
      metaSha256,
      distributionBytes,
      version: target.version,
      includes:
        target.id === "standalone"
          ? target.definitions.map(({ id }) => ({ id, version: registry.scripts[id].version }))
          : undefined,
      matches: patterns,
      tags: [...new Set(target.definitions.flatMap(({ tags = [] }) => tags))].sort(),
      features: [...new Set(target.definitions.flatMap(({ features = [] }) => features))].sort(),
      sha256,
    },
  };
}

// ============================================================================
// // @TODO: Mover para build/audit-reporters.mjs
// ============================================================================
/**
 * Consolida métricas estáticas do grafo de dependências (módulos compartilhados entre
 * scripts, features ativas e elegibilidade a tree-shaking por target).
 */
export function buildRuntimeAndEditorAudits(targets, runtimeFeatureAudit) {
  const moduleConsumers = new Map();

  for (const [scriptId, analysis] of Object.entries(runtimeFeatureAudit.scripts)) {
    for (const module of analysis.modules) {
      let item = moduleConsumers.get(module.file);
      if (!item) {
        item = { file: module.file, sourceBytes: module.sourceBytes, scripts: [] };
        moduleConsumers.set(module.file, item);
      }
      item.scripts.push(scriptId);
    }
  }

  runtimeFeatureAudit.sharedModules = [...moduleConsumers.values()]
    .filter((m) => m.scripts.length > 1)
    .map((m) => ({
      ...m,
      scripts: m.scripts.sort(),
      aggregateSourceBytes: m.sourceBytes * m.scripts.length,
    }))
    .sort((a, b) => b.aggregateSourceBytes - a.aggregateSourceBytes || a.file.localeCompare(b.file));

  runtimeFeatureAudit.summary = {
    uniqueModules: moduleConsumers.size,
    sharedModules: runtimeFeatureAudit.sharedModules.length,
    sharedSourceBytesAcrossScripts: runtimeFeatureAudit.sharedModules.reduce(
      (sum, m) => sum + m.aggregateSourceBytes,
      0,
    ),
  };

  for (const target of targets) {
    const scripts = target.definitions.map(({ id }) => runtimeFeatureAudit.scripts[id]);
    const features = [...new Set(scripts.flatMap((s) => s.features))].sort();
    const paths = [...new Set(scripts.flatMap((s) => s.paths || []))].sort();
    runtimeFeatureAudit.targets[target.id] = {
      scripts: target.definitions.map(({ id }) => id),
      features,
      paths,
      dynamic: scripts.some((s) => s.dynamic),
      dynamicFiles: [...new Set(scripts.flatMap((s) => s.dynamicFiles))].sort(),
      dynamicImports: scripts.some((s) => s.dynamicImports),
      dynamicImportFiles: [...new Set(scripts.flatMap((s) => s.dynamicImportFiles || []))].sort(),
      treeShaken: !scripts.some((s) => s.dynamic) && target.id !== "standalone",
    };
  }
}

/**
 * Valida invariantes pós-build (como exatamente 1 React root por mundo quando React está ativo)
 * e calcula o peso dos editores pesados (CodeMirror, Lezer, Acorn) nos bundles finais.
 */
export function finalizePostBuildAudits(runtimeFeatureAudit, classAudit) {
  for (const [target, measurements] of Object.entries(classAudit)) {
    const prefix = `${target}:`;
    const runtime = Object.entries(runtimeFeatureAudit.bundles)
      .filter(([key]) => key.startsWith(prefix))
      .map(([world, stats]) => ({ world: world.slice(prefix.length), ...stats }));

    runtimeFeatureAudit.targets[target].output = {
      scriptBytes: measurements.scriptBytes,
      requireBytes: measurements.requireBytes,
      embeddedBytes: measurements.embeddedBytes,
      duplicateBytes: measurements.duplicateBytes,
      totalBytes: measurements.totalBytes,
      unmeasuredRequires: measurements.unmeasuredRequires,
      complete: measurements.complete,
      bytes: measurements.bytes,
      gzipBytes: measurements.gzipBytes,
      brotliBytes: measurements.brotliBytes,
      debugBytes: measurements.debugBytes,
      debugGzipBytes: measurements.debugGzipBytes,
      runtimes: runtime.map(
        ({ world, bytes, includedModuleCount, topModules, featureDefines, reactRootAudit }) => ({
          world,
          bytes,
          includedModuleCount,
          reactRootAudit,
          topModules,
          featureDefines,
        }),
      ),
    };
  }

  const bundleEntries = Object.entries(runtimeFeatureAudit.bundles);
  const invalidRoot = bundleEntries.some(([, stats]) => {
    const expectsReact = stats.featureDefines?.__ROD_FEATURE_REACT__ !== false;
    return expectsReact
      ? stats.reactRootAudit?.roots !== 1 || stats.reactRootAudit?.owner !== "src/core/react-root-owner.ts"
      : stats.reactRootAudit?.roots !== 0 || stats.reactRootAudit?.owner !== null;
  });
  if (invalidRoot) {
    throw new Error("[React root ownership] Missing or invalid per-world root audit report");
  }

  const retainedConsumers = new Map();
  for (const [bundle, stats] of bundleEntries) {
    for (const module of stats.modules) {
      if (module.renderedBytes <= 0) continue;
      let current = retainedConsumers.get(module.id);
      if (!current) {
        current = {
          module: module.id,
          bundles: [],
          aggregateRenderedBytes: 0,
          maxRenderedBytes: 0,
        };
        retainedConsumers.set(module.id, current);
      }
      current.bundles.push({ bundle, renderedBytes: module.renderedBytes });
      current.aggregateRenderedBytes += module.renderedBytes;
      if (module.renderedBytes > current.maxRenderedBytes) {
        current.maxRenderedBytes = module.renderedBytes;
      }
    }
  }

  runtimeFeatureAudit.repeatedRenderedModules = [...retainedConsumers.values()]
    .filter((entry) => entry.bundles.length > 1)
    .sort((a, b) => b.aggregateRenderedBytes - a.aggregateRenderedBytes || a.module.localeCompare(b.module));

  runtimeFeatureAudit.summary.repeatedRenderedModules = runtimeFeatureAudit.repeatedRenderedModules.length;

  const editorFamilies = [
    ["codemirror", (id) => id.includes("node_modules/@codemirror/")],
    ["lezer", (id) => id.includes("node_modules/@lezer/")],
    ["acorn", (id) => id.includes("node_modules/acorn/")],
  ];

  return {
    schema: 1,
    note: "renderedBytes are pre-minification Rolldown contributions, not gzip or estimated download savings",
    bundles: Object.fromEntries(
      bundleEntries.map(([target, stats]) => {
        const families = Object.fromEntries(
          editorFamilies.map(([family, pattern]) => {
            const modules = stats.modules.filter((item) => item.renderedBytes > 0 && pattern(item.id));
            return [
              family,
              {
                renderedBytes: modules.reduce((total, item) => total + item.renderedBytes, 0),
                modules: modules.map(({ id, renderedBytes }) => ({ id, renderedBytes })),
              },
            ];
          }),
        );
        return [
          target,
          {
            families,
            totalEditorRenderedBytes: Object.values(families).reduce(
              (total, item) => total + item.renderedBytes,
              0,
            ),
          },
        ];
      }),
    ),
  };
}

// ============================================================================
// // @TODO: Mover para build/checksums.mjs
// ============================================================================
/**
 * Percorre recursivamente o diretório de saída (`dist/`) e gera linhas no formato padrão
 * `sha256sum` (`<hash>  <caminho/relativo>`), ordenadas deterministicamente.
 */
export async function generateDirectoryChecksums(directory) {
  async function collectFiles(dir, prefix = "") {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const tasks = entries.map(async (entry) => {
      const relative = path.posix.join(prefix, entry.name);
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) return collectFiles(absolute, relative);
      if (entry.isFile()) {
        const content = await fs.readFile(absolute);
        const hash = createHash("sha256").update(content).digest("hex");
        return [{ relative, line: `${hash}  ${relative}` }];
      }
      return [];
    });
    return (await Promise.all(tasks)).flat();
  }

  const results = await collectFiles(directory);
  results.sort((a, b) => a.relative.localeCompare(b.relative));
  return results.map((r) => r.line).join("\n") + "\n";
}

// ============================================================================
// ORQUESTRADOR PRINCIPAL (build/index.mjs)
// ============================================================================
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist");
const fragmentsDir = path.join(out, ".fragments");
const iconSource = path.join(root, "assets", "icons");

const requestedArg = process.argv.find((arg) => arg.startsWith("--targets="));
const requestedTargets = requestedArg ? new Set(requestedArg.slice(10).split(",").filter(Boolean)) : null;

const isListTargets = process.argv.includes("--list-targets");
const isFragment = process.argv.includes("--fragment");
const isMerge = process.argv.includes("--merge");

const pkgRaw = await fs.readFile(path.join(root, "package.json"), "utf8");
const { version } = JSON.parse(pkgRaw);
const versionRegistry = await loadVersionRegistry(root, definitions);

const allTargets = [
  {
    id: "standalone",
    definitions: definitions.filter((item) => item.id !== "inspektor"),
    name: "🌻 Userscripts CF · Standalone",
    namespace: "https://rod.migos.club/userscripts-cf/standalone",
    version: versionForTarget("standalone", version, versionRegistry),
  },
  ...definitions.map((item) => ({
    id: item.id,
    definitions: [item],
    name: item.name,
    namespace: item.namespace,
    version: versionForTarget(item.id, version, versionRegistry),
  })),
  {
    id: "unified",
    definitions: definitions.filter((item) => item.unified !== false),
    name: distribution.unified?.name || "Userscripts CF · Unificado",
    namespace: distribution.unified?.namespace,
    version: versionForTarget("unified", version, versionRegistry),
  },
];

// Modo --list-targets: saída limpa para dynamic matrix no GitHub Actions
if (isListTargets) {
  process.stdout.write(JSON.stringify(allTargets.map((t) => t.id)) + "\n");
  process.exit(0);
}

const reporter = new AgentReporter("BUILD", `userscripts-cf v${version}`);
reporter.banner();

// STEP 1: Validação & Ownership
const { baseURL, targets } = await reporter.step(
  "validate configuration & react root ownership",
  async (log) => {
    const [reactRootOwnership, cleanBaseURL] = await Promise.all([
      auditReactRootOwnership(root),
      validateConfiguration(root, definitions, distribution, version),
    ]);

    log.pass("package.json & distribution URL", cleanBaseURL);
    log.pass("userscript entries validated", `${definitions.length} definitions`);
    log.pass("react root ownership", JSON.stringify(reactRootOwnership));

    if (
      requestedTargets &&
      (!requestedTargets.size || [...requestedTargets].some((id) => !allTargets.some((t) => t.id === id)))
    ) {
      throw new Error(`Invalid --targets: ${[...requestedTargets].join(",")}`);
    }

    return { baseURL: cleanBaseURL, targets: allTargets };
  },
);

// STEP 2: Análise de Grafo & Output Clean
const runtimeFeatureAudit = await reporter.step(
  "analyze runtime dependency graphs & prepare dist",
  async (log) => {
    const audit = { scripts: {}, targets: {}, bundles: {} };

    const [, analyzedScripts] = await Promise.all([
      (async () => {
        // No modo --merge, dist/ já contém os artefatos baixados da matriz
        if (!isMerge) {
          await fs.rm(out, { recursive: true, force: true });
          await fs.mkdir(path.join(out, "icons"), { recursive: true });
        }
        if (isFragment) {
          await fs.mkdir(fragmentsDir, { recursive: true });
        }
      })(),
      Promise.all(
        definitions.map(async (definition) => ({
          id: definition.id,
          graph: await analyzeRuntimeGraph(definition.entry, { root }),
        })),
      ),
    ]);

    for (const { id, graph } of analyzedScripts) {
      audit.scripts[id] = graph;
    }
    buildRuntimeAndEditorAudits(targets, audit);

    log.pass(isMerge ? "preserved merged directory" : "cleaned output directory", path.relative(root, out));
    log.pass(
      "dependency graph resolved",
      `${audit.summary.uniqueModules} unique · ${audit.summary.sharedModules} shared`,
    );

    return audit;
  },
);

// STEP 3: Compilação Paralela dos Targets (ou leitura dos fragmentos no --merge)
let manifest;
let classAudit;

if (!isMerge) {
  const stepResult = await reporter.step("compile & minify userscript targets", async (log) => {
    const activeTargets = [];
    for (const t of targets) {
      if (!requestedTargets || requestedTargets.has(t.id)) {
        activeTargets.push(t);
      } else {
        log.skip(t.id, "filtered by --targets");
      }
    }

    const mode = requestedTargets ? "SELECTIVE BUILD" : "FULL BUILD";
    const reason =
      process.env.BUILD_REASON ||
      (requestedTargets
        ? "Explicit --targets selection"
        : "No target filter supplied; complete distribution requested");
    log.info(mode, reason);
    log.table({
      Event: process.env.GITHUB_EVENT_NAME || "local CLI",
      Targets: `${activeTargets.length}/${targets.length}`,
      Skipped: targets.length - activeTargets.length,
      Bundles: "standalone = all modules except inspektor; unified = opted-in modules; individual = one module",
    });
    reportTable(
      log,
      "Selected bundles",
      activeTargets.map((target) => ({
        target: target.id,
        kind: target.id === "standalone" || target.id === "unified" ? "aggregate" : "individual",
        modules: target.definitions.map(({ id }) => id).join(", "),
        reason: process.env.BUILD_TARGET_REASONS
          ? JSON.parse(process.env.BUILD_TARGET_REASONS)[target.id] || reason
          : reason,
      })),
    );
    if (process.env.GITHUB_STEP_SUMMARY) {
      await fs.appendFile(
        process.env.GITHUB_STEP_SUMMARY,
        "\n### Build decision: " +
          mode +
          "\n\n" +
          reason +
          "\n\n" +
          "**Targets:** " +
          activeTargets.length +
          "/" +
          targets.length +
          "\n\n" +
          activeTargets.map((target) => "- `" + target.id + "`").join("\n") +
          "\n",
      );
    }

    const catalog = definitions.map(({ id, name, matches, exclude, excludeMatches, excludes, includes }) => ({
      id,
      name,
      matches,
      exclude,
      excludeMatches,
      excludes,
      includes,
    }));

    // Limita a concorrência padrão ao número de CPUs disponíveis para evitar contenção
    // no thread pool libuv (fs/zlib) e picos de memória durante os bundlings simultâneos.
    const defaultConcurrency = Math.max(1, Math.min(activeTargets.length, os.availableParallelism?.() ?? 4));
    const requestedConcurrency = Number(process.env.ROD_BUILD_CONCURRENCY ?? defaultConcurrency);
    if (!Number.isSafeInteger(requestedConcurrency) || requestedConcurrency < 1) {
      throw new Error("ROD_BUILD_CONCURRENCY must be a positive integer");
    }
    const concurrency = Math.min(requestedConcurrency, activeTargets.length);
    const buildResults = new Array(activeTargets.length);
    const timings = [];
    const startedAt = performance.now();
    let cursor = 0;

    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (cursor < activeTargets.length) {
          const index = cursor++;
          const target = activeTargets[index];
          const started = performance.now();
          try {
            buildResults[index] = await compileTarget(target, {
              root,
              out,
              iconSource,
              baseURL,
              registry: versionRegistry,
              catalog,
              runtimeFeatureAudit,
              log,
            });
          } finally {
            timings.push({ target: target.id, ms: Math.round(performance.now() - started) });
          }
        }
      }),
    );

    timings.sort((a, b) => b.ms - a.ms);
    const wallMs = Math.round(performance.now() - startedAt);
    const vendorCache = vendorCacheMetrics();
    const requests = vendorCache.hits + vendorCache.misses;
    const hitRate = requests ? vendorCache.hits / requests : 0;
    reportTable(log, "Vendor transform cache", [{ ...vendorCache, hitRate: (hitRate * 100).toFixed(1) + "%" }]);
    reportTable(log, "Build duration by target", timings);
    await fs.writeFile(
      path.join(out, "build-timings.json"),
      JSON.stringify({ concurrency, wallMs, targets: timings, vendorCache: { ...vendorCache, hitRate } }, null, 2) + "\n",
    );
    if (process.env.GITHUB_STEP_SUMMARY) {
      await fs.appendFile(
        process.env.GITHUB_STEP_SUMMARY,
        [
          "\n### Bundle build timings",
          `Wall time: ${wallMs} ms · concurrency: ${concurrency}`,
          "",
          `Vendor cache: ${vendorCache.hits}/${requests} hits · ${(hitRate * 100).toFixed(1)}% · ${vendorCache.evictions} evictions`,
          "",
          "| Target | Duration (ms) |",
          "|---|---:|",
          ...timings.map(({ target, ms }) => `| ${target} | ${ms} |`),
          "",
        ].join("\n"),
      );
    }

    // Salva fragmentos individuais para serem unificados no job de merge
    if (isFragment) {
      await Promise.all(
        buildResults.map((res) => {
          const targetBundles = Object.fromEntries(
            Object.entries(runtimeFeatureAudit.bundles).filter(([key]) => key.startsWith(`${res.targetId}:`)),
          );
          return fs.writeFile(
            path.join(fragmentsDir, `${res.targetId}.json`),
            JSON.stringify({ ...res, bundles: targetBundles }, null, 2) + "\n",
          );
        }),
      );
      log.pass("fragment metadata saved", `${buildResults.length} fragment(s)`);
    }

    return {
      manifest: {
        schema: 1,
        version,
        baseURL,
        scripts: buildResults.map((r) => r.manifestEntry),
      },
      classAudit: Object.fromEntries(buildResults.map((r) => [r.targetId, r.auditEntry])),
    };
  });

  manifest = stepResult.manifest;
  classAudit = stepResult.classAudit;
} else {
  const mergedResult = await reporter.step("merge matrix build fragments", async (log) => {
    const fragmentFiles = (await fs.readdir(fragmentsDir)).filter((f) => f.endsWith(".json"));
    const fragmentsById = new Map();

    for (const file of fragmentFiles) {
      const data = JSON.parse(await fs.readFile(path.join(fragmentsDir, file), "utf8"));
      fragmentsById.set(data.targetId, data);
      Object.assign(runtimeFeatureAudit.bundles, data.bundles);
    }

    // Garante que todos os targets esperados estão presentes e preserva a ordem original
    const orderedResults = targets.map((t) => {
      const frag = fragmentsById.get(t.id);
      if (!frag) throw new Error(`Missing build fragment for target: ${t.id}`);
      return frag;
    });

    await fs.rm(fragmentsDir, { recursive: true, force: true });
    log.pass("merged fragments into unified state", `${orderedResults.length} targets`);

    return {
      manifest: {
        schema: 1,
        version,
        baseURL,
        scripts: orderedResults.map((r) => r.manifestEntry),
      },
      classAudit: Object.fromEntries(orderedResults.map((r) => [r.targetId, r.auditEntry])),
    };
  });

  manifest = mergedResult.manifest;
  classAudit = mergedResult.classAudit;
}

// No modo --fragment, para por aqui: os artefatos parciais serão reunidos no job final
if (isFragment) {
  reporter.summary({
    Mode: "fragment",
    Targets: `${manifest.scripts.length} built`,
  });
  process.exit(0);
}

// STEP 4: Auditorias Pós-Build & Relatórios JSON
await reporter.step("audit bundles, react roots & editor footprint", async (log) => {
  const editorAudit = finalizePostBuildAudits(runtimeFeatureAudit, classAudit);
  // Formatting is loaded as external ESM only after explicit user interaction.
  for (const [target, report] of Object.entries(runtimeFeatureAudit.bundles)) {
    const embeddedFormatter = report.modules.filter(
      (module) => module.renderedBytes > 0 && /(?:^|\/)node_modules\/prettier\//.test(module.id.replaceAll("\\", "/")),
    );
    if (embeddedFormatter.length) {
      throw new Error(`Embedded Prettier regression in ${target}: ${embeddedFormatter.map((module) => module.id).join(", ")}`);
    }
  }
  // Prevent the retired editor engine from returning to any installable bundle.
  for (const [target, report] of Object.entries(editorAudit.bundles)) {
    if (report.families.codemirror.renderedBytes > 0) {
      throw new Error(`CodeMirror regression in ${target}: ${report.families.codemirror.renderedBytes} rendered bytes`);
    }
  }

  reportTable(
    log,
    "React root ownership by target/world",
    Object.entries(runtimeFeatureAudit.bundles).map(([target, stats]) => ({
      target,
      roots: stats.reactRootAudit?.roots ?? "missing",
      owner: stats.reactRootAudit?.owner ?? "vanilla",
    })),
  );

  reportTable(
    log,
    "Largest repeated dependencies (unminified rendered bytes)",
    runtimeFeatureAudit.repeatedRenderedModules
      .slice(0, 20)
      .map(({ module, bundles, aggregateRenderedBytes, maxRenderedBytes }) => ({
        module,
        consumers: bundles.length,
        aggregateRenderedBytes,
        maxRenderedBytes,
      })),
  );

  reportTable(
    log,
    "Largest retained runtime modules by target/world",
    Object.entries(runtimeFeatureAudit.bundles).flatMap(([target, stats]) =>
      (stats.topModules || [])
        .slice(0, 5)
        .map(({ id, renderedBytes }) => ({ target, module: id, renderedBytes })),
    ),
  );

  reportTable(
    log,
    "Editor dependency footprint (pre-minification)",
    Object.entries(editorAudit.bundles).map(([target, report]) => ({
      target,
      codemirror: report.families.codemirror.renderedBytes,
      lezer: report.families.lezer.renderedBytes,
      acorn: report.families.acorn.renderedBytes,
    })),
  );

  reportTable(
    log,
    "Bundle sizes & CSS class audit",
    Object.entries(classAudit).map(([target, audit]) => ({
      target,
      bytes: audit.bytes,
      gzip: audit.gzipBytes,
      brotli: audit.brotliBytes,
      debug: audit.debugBytes,
      debugGzip: audit.debugGzipBytes,
      staticClasses: audit.staticClasses,
      dynamicReferences: audit.dynamicReferences,
    })),
  );

  await Promise.all([
    fs.writeFile(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n"),
    fs.writeFile(
      path.join(out, "versions.json"),
      JSON.stringify(
        {
          schemaVersion: 1,
          packageVersion: version,
          commit: process.env.GITHUB_SHA || process.env.CF_PAGES_COMMIT_SHA || "local",
          scripts: Object.fromEntries(
            manifest.scripts.map((item) => [
              item.id,
              {
                version: item.version,
                file: item.file,
                sha256: item.sha256,
                includes: item.includes || [],
              },
            ]),
          ),
        },
        null,
        2,
      ) + "\n",
    ),
    fs.writeFile(path.join(out, "editor-dependency-audit.json"), JSON.stringify(editorAudit, null, 2) + "\n"),
    fs.writeFile(
      path.join(out, "runtime-feature-audit.json"),
      JSON.stringify(runtimeFeatureAudit, null, 2) + "\n",
    ),
    fs.writeFile(path.join(out, "css-class-audit.json"), JSON.stringify(classAudit, null, 2) + "\n"),
  ]);

  log.pass("manifest.json & audit reports written", "4 JSON files");
});

// STEP 5: Auditoria de Eventos & Checksums
const checksumCount = await reporter.step("run event audit & generate SHA256SUMS", async (log) => {
  const [, checksumsContent] = await Promise.all([
    execFileAsync(process.execPath, [path.join(root, "build/audit-events.mjs")], { cwd: root }).then(
      ({ stdout, stderr }) => {
        if (stdout) process.stdout.write(stdout);
        if (stderr) process.stderr.write(stderr);
      },
    ),
    generateDirectoryChecksums(out),
  ]);

  await fs.writeFile(path.join(out, "SHA256SUMS"), checksumsContent);
  const count = checksumsContent.trim().split("\n").length;
  log.pass("event audit script completed");
  log.pass("SHA256SUMS generated", `${count} files hashed`);
  return count;
});

reporter.summary({
  Targets: `${manifest.scripts.length} built`,
  Artifacts: `${checksumCount} files`,
});
