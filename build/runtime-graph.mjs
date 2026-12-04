import fs from "node:fs/promises";
import path from "node:path";
import { parse } from "@babel/parser";
import { parseSource } from "./source-parser.mjs";
import { analyzeRuntimeUsage } from "./runtime-usage.mjs";
import { analyzeSDKRuntimeUsage } from "./sdk-runtime-usage.mjs";

const extensions = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"];
const scriptExtRegex = /\.(?:[cm]?[jt]sx?)$/i;

/**
 * Resolve imports locais relativos a partir de um arquivo, suportando
 * mapeamento de extensões compiladas (.js/.mjs/.cjs) para fontes (.ts/.mts/.cts).
 *
 * @param {string} from Caminho absoluto do arquivo importador
 * @param {string} specifier Especificador do import
 * @returns {Promise<string | null>}
 */
async function resolveLocal(from, specifier, root) {
  if (!specifier.startsWith(".") && !specifier.startsWith("@/")) return null;

  const cleanSpecifier = specifier.split(/[?#]/, 1)[0];
  // Ignora assets estáticos (ex: .css, .png, .svg), mas permite extensões de script e .json
  if (
    !scriptExtRegex.test(cleanSpecifier) &&
    !cleanSpecifier.endsWith(".json") &&
    /\.[a-z0-9]+$/i.test(cleanSpecifier)
  ) {
    return null;
  }

  const base = cleanSpecifier.startsWith("@/")
    ? path.resolve(root, "src", cleanSpecifier.slice(2))
    : path.resolve(path.dirname(from), cleanSpecifier);
  const candidates = new Set([base]);

  if (scriptExtRegex.test(base)) {
    const withoutExtension = base.replace(scriptExtRegex, "");
    for (const ext of extensions) candidates.add(withoutExtension + ext);
  }

  for (const ext of extensions) candidates.add(base + ext);
  for (const ext of extensions) candidates.add(path.join(base, "index" + ext));

  for (const candidate of candidates) {
    try {
      if ((await fs.stat(candidate)).isFile()) return candidate;
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
    }
  }

  throw new Error(`Unresolved local import ${JSON.stringify(specifier)} from ${from}`);
}

/**
 * Parse a source file with the same Babel parser already used by the build
 * pipeline and collect every statically resolvable module edge.
 *
 * @param {string} source
 * @param {string} filename
 * @param {string} relPath
 * @param {Set<string>} dynamicImportFiles Files that contain non-literal import() expressions
 * @returns {Set<string>}
 */
export function collectModuleSpecifiers(source, filename, relPath, dynamicImportFiles, engine = "oxc") {
  let ast;
  if (engine === "oxc") {
    ast = parseSource(filename, source, { sourceType: "unambiguous" });
  } else {
    const plugins = ["importAttributes", ["decorators", { decoratorsBeforeExport: true }]];
    if (/\.(?:ts|mts|cts|tsx)$/i.test(filename)) plugins.unshift("typescript");
    if (/\.(?:jsx|tsx)$/i.test(filename)) plugins.unshift("jsx");

    const options = { sourceType: "unambiguous", plugins, errorRecovery: false };
    try {
      ast = parse(source, options);
    } catch (error) {
      if (
        error.reasonCode !== "MissingOneOfPlugins" ||
        !error.missingPlugin?.includes("typescript") ||
        plugins.includes("typescript")
      ) {
        throw new Error(`Cannot parse runtime graph source ${relPath}: ${error.message}`, { cause: error });
      }
      try {
        ast = parse(source, { ...options, plugins: ["typescript", ...plugins] });
      } catch (retryError) {
        throw new Error(`Cannot parse runtime graph source ${relPath}: ${retryError.message}`, {
          cause: retryError,
        });
      }
    }
  }
  const specifiers = new Set();

  for (const node of ast.program.body) {
    if (!node.source || !["StringLiteral", "Literal"].includes(node.source.type)) {
      continue;
    }
    if (node.type === "ImportDeclaration") {
      if (node.importKind === "type") {
        continue;
      }
      if (node.specifiers.length && node.specifiers.every((specifier) => specifier.importKind === "type")) {
        continue;
      }
      specifiers.add(node.source.value);
    } else if (node.type === "ExportNamedDeclaration") {
      if (
        node.exportKind === "type" ||
        (node.specifiers.length && node.specifiers.every((specifier) => specifier.exportKind === "type"))
      ) {
        continue;
      }
      specifiers.add(node.source.value);
    } else if (node.type === "ExportAllDeclaration" && node.exportKind !== "type") {
      specifiers.add(node.source.value);
    }
  }

  walkModuleAst(ast.program, (node) => {
    if (node.type === "ImportExpression") {
      if (["StringLiteral", "Literal"].includes(node.source?.type) && typeof node.source.value === "string") {
        specifiers.add(node.source.value);
      } else if (node.source?.type === "TemplateLiteral" && node.source.expressions.length === 0) {
        specifiers.add(node.source.quasis[0]?.value?.cooked ?? node.source.quasis[0]?.value?.raw ?? "");
      } else {
        dynamicImportFiles.add(relPath);
      }
      return;
    }

    if (node.type !== "CallExpression") return;

    const argument = node.arguments?.[0];

    if (node.callee?.type === "Import") {
      if (["StringLiteral", "Literal"].includes(argument?.type) && typeof argument.value === "string") {
        specifiers.add(argument.value);
      } else if (argument?.type === "TemplateLiteral" && argument.expressions.length === 0) {
        specifiers.add(argument.quasis[0]?.value?.cooked ?? argument.quasis[0]?.value?.raw ?? "");
      } else if (argument) {
        dynamicImportFiles.add(relPath);
      }
      return;
    }

    if (node.callee?.type === "Identifier" && node.callee.name === "require") {
      if (["StringLiteral", "Literal"].includes(argument?.type) && typeof argument.value === "string") {
        specifiers.add(argument.value);
      } else if (argument?.type === "TemplateLiteral" && argument.expressions.length === 0) {
        specifiers.add(argument.quasis[0]?.value?.cooked ?? argument.quasis[0]?.value?.raw ?? "");
      }
    }
  });

  specifiers.delete("");
  return specifiers;
}

/**
 * Walk Babel AST nodes without pulling in @babel/traverse.
 *
 * @param {any} node
 * @param {(node: any) => void} visitor
 */
function walkModuleAst(node, visitor) {
  if (!node || typeof node !== "object") return;
  visitor(node);

  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "start" || key === "end" || key === "tokens" || key === "comments") {
      continue;
    }

    const child = node[key];
    if (Array.isArray(child)) {
      for (const item of child) {
        if (item && typeof item.type === "string") walkModuleAst(item, visitor);
      }
    } else if (child && typeof child.type === "string") {
      walkModuleAst(child, visitor);
    }
  }
}

/**
 * Analisa o grafo estático de uso de features do runtime em todos os imports locais alcançáveis.
 *
 * @param {string} entry Caminho do ponto de entrada (relativo a `root` ou absoluto)
 * @param {{ root?: string }} [options={}]
 */
export async function analyzeRuntimeGraph(entry, { root = process.cwd() } = {}) {
  const rootPath = path.resolve(root);
  const requestedEntry = path.resolve(rootPath, entry);
  const entryCandidates = new Set([requestedEntry]);

  if (scriptExtRegex.test(requestedEntry)) {
    const stem = requestedEntry.replace(scriptExtRegex, "");
    for (const ext of [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]) {
      entryCandidates.add(stem + ext);
    }
  }

  let resolvedEntry;
  for (const candidate of entryCandidates) {
    try {
      if ((await fs.stat(candidate)).isFile()) {
        resolvedEntry = candidate;
        break;
      }
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
    }
  }

  if (!resolvedEntry) {
    throw new Error(`Runtime graph entry not found: ${entry}`);
  }

  const pending = [resolvedEntry];
  /** @type {Set<string>} */
  const visited = new Set();
  /** @type {Set<string>} */
  const features = new Set();
  /** @type {Set<string>} */
  const paths = new Set();
  /** @type {Set<string>} */
  const dynamicContextFiles = new Set();
  /** @type {Set<string>} */
  const dynamicImportFiles = new Set();
  /** @type {{ file: string, sourceBytes: number }[]} */
  const modules = [];
  const edges = [];
  const externalImports = new Set();
  let unresolvedSDKSetup = false;
  let verifiedSDKSetup = false;

  while (pending.length > 0) {
    const filename = /** @type {string} */ (pending.pop());
    if (visited.has(filename)) continue;

    if (filename !== rootPath && !filename.startsWith(rootPath + path.sep)) {
      throw new Error(`Import outside project: ${filename}`);
    }

    visited.add(filename);
    const source = await fs.readFile(filename, "utf8");
    const relPath = path.relative(rootPath, filename).split(path.sep).join("/");

    modules.push({
      file: relPath,
      sourceBytes: Buffer.byteLength(source),
    });

    // Arquivos JSON não possuem código executável nem imports
    if (filename.endsWith(".json")) continue;

    // !!! BROTO SDK COMPATIBILITY: Keep the adapter out of per-script capability inference.
    // Its ctx accesses describe the framework implementation, not the consumer requirements.
    // Only remove this exception after the SDK adapter and legacy runtime are fully unified.
    const sdkAdapter = relPath === "src/runtime/broto/sdk.ts";
    const usage = sdkAdapter
      ? { features: [], paths: [], dynamic: false }
      : analyzeRuntimeUsage(source, filename, { includePaths: true });
    const sdkUsage = sdkAdapter
      ? { features: [], paths: [], dynamic: false, externalSetup: false, typedSetup: false }
      : analyzeSDKRuntimeUsage(source, filename);
    for (const feature of [...usage.features, ...sdkUsage.features]) features.add(feature);
    for (const capabilityPath of [...(usage.paths || []), ...sdkUsage.paths]) paths.add(capabilityPath);
    if (usage.dynamic || sdkUsage.dynamic) dynamicContextFiles.add(relPath);
    unresolvedSDKSetup ||= sdkUsage.externalSetup;
    verifiedSDKSetup ||= sdkUsage.typedSetup;

    const specifiers = collectModuleSpecifiers(source, filename, relPath, dynamicImportFiles);

    for (const specifier of specifiers) {
      const dependency = await resolveLocal(filename, specifier, rootPath);
      if (dependency)
        edges.push({
          from: relPath,
          to: path.relative(rootPath, dependency).split(path.sep).join("/"),
          specifier,
        });
      else if (!specifier.startsWith(".") && !specifier.startsWith("@/")) externalImports.add(specifier);
      if (dependency && !visited.has(dependency)) {
        pending.push(dependency);
      }
    }
  }

  return {
    edges: edges.sort(
      (a, b) =>
        a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.specifier.localeCompare(b.specifier),
    ),
    externalImports: [...externalImports].sort(),
    features: [...features].sort(),
    paths: [...paths].sort(),
    // "dynamic" means ScriptContext access cannot be proven statically and
    // therefore runtime feature tree-shaking must fall back to the full API.
    // Non-literal import() is tracked independently: loading an arbitrary
    // module does not imply arbitrary access to the userscript ScriptContext.
    dynamic: dynamicContextFiles.size > 0 || (unresolvedSDKSetup && !verifiedSDKSetup),
    dynamicFiles: [...dynamicContextFiles].sort(),
    dynamicImports: dynamicImportFiles.size > 0,
    dynamicImportFiles: [...dynamicImportFiles].sort(),
    files: [...visited].map((file) => path.relative(rootPath, file).split(path.sep).join("/")).sort(),
    // Source bytes are diagnostic only; not bundled/minified byte attribution.
    sourceBytes: modules.reduce((sum, item) => sum + item.sourceBytes, 0),
    modules: modules.sort((a, b) => b.sourceBytes - a.sourceBytes || a.file.localeCompare(b.file)),
  };
}
