import path from "node:path";
import { parseSource } from "./source-parser.mjs";

const MATCH_PATTERN_RE = /^(?:\*|https?):\/\/[^\s/]+\/\S*$/;
const SCRIPT_EXT_RE = /\.[cm]?[jt]sx?$/i;
const DEFAULT_SCRIPT_SOURCE = "src/runtime/broto/capabilities/manifest";
const DEFAULT_CORE_SOURCE = "src/runtime/broto/capabilities/core";
const DEFAULT_CAPABILITY_PREFIX = "src/runtime/broto/capabilities/";

function fail(node, message) {
  const loc = node?.start;
  throw new Error("BROTO E120: " + message + (Number.isInteger(loc) ? " at offset " + loc : ""));
}

function unwrapParens(node) {
  let current = node;
  while (current?.type === "ParenthesizedExpression") {
    current = current.expression;
  }
  return current;
}

export function normalizeImportSource(source, filename, root = process.cwd()) {
  if (typeof source !== "string") return "";
  let normalized = source;
  if (normalized.startsWith("@/")) {
    normalized = "src/" + normalized.slice(2);
  } else if (normalized.startsWith(".")) {
    const posixFilename = filename.replace(/\\/g, "/");
    const dir = path.posix.dirname(posixFilename);
    normalized = path.posix.normalize(dir === "." ? normalized : path.posix.join(dir, normalized));
    if (path.posix.isAbsolute(normalized)) {
      const posixRoot = root.replace(/\\/g, "/");
      normalized = path.posix.relative(posixRoot, normalized);
    }
  }
  return normalized.replace(SCRIPT_EXT_RE, "");
}

function isAllowedScriptSource(source, filename, options) {
  const normalized = normalizeImportSource(source, filename, options.root);
  if (options.allowedScriptSources) {
    return options.allowedScriptSources.includes(source) || options.allowedScriptSources.includes(normalized);
  }
  return normalized === DEFAULT_SCRIPT_SOURCE;
}

function isAllowedCapabilitySource(source, filename, options) {
  const normalized = normalizeImportSource(source, filename, options.root);
  if (options.allowedCapabilitySources) {
    return (
      options.allowedCapabilitySources.includes(source) ||
      options.allowedCapabilitySources.includes(normalized)
    );
  }
  return (
    normalized.startsWith(DEFAULT_CAPABILITY_PREFIX) &&
    normalized !== DEFAULT_SCRIPT_SOURCE &&
    normalized !== DEFAULT_CORE_SOURCE
  );
}

function properties(rawNode) {
  const node = unwrapParens(rawNode);
  if (node?.type !== "ObjectExpression") fail(node, "Expected literal object");
  const result = new Map();
  for (const prop of node.properties) {
    if (prop.computed || prop.type !== "Property" || prop.kind !== "init")
      fail(prop, "Computed keys and spreads are not supported");
    const key = prop.key.name ?? prop.key.value;
    if (typeof key !== "string" || result.has(key)) fail(prop, "Invalid or duplicate key");
    result.set(key, prop.value);
  }
  return result;
}

function literal(rawNode) {
  const node = unwrapParens(rawNode);
  if (
    node?.type === "Literal" &&
    !node.regex &&
    !node.bigint &&
    (node.value === null || ["string", "boolean", "number"].includes(typeof node.value))
  )
    return node.value;
  if (node?.type === "ArrayExpression") {
    return node.elements.map((element) => {
      if (!element) fail(node, "Sparse arrays are not supported");
      return literal(element);
    });
  }
  if (node?.type === "ObjectExpression") {
    const object = {};
    for (const [key, value] of properties(node)) {
      if (key === "__proto__") fail(value, "Forbidden literal key __proto__");
      object[key] = literal(value);
    }
    return object;
  }
  fail(node, "Expected static literal");
}

export function parseBrotoManifest(source, filename = "manifest.tsx", options = {}) {
  const ast = parseSource(filename, source, { sourceType: "module" });
  const imports = new Map();
  for (const node of ast.program.body) {
    if (node.type !== "ImportDeclaration" || node.importKind === "type") continue;
    for (const spec of node.specifiers) {
      if (spec.type === "ImportSpecifier" && spec.importKind !== "type") {
        imports.set(spec.local.name, {
          source: node.source.value,
          name: spec.imported.name ?? spec.imported.value,
        });
      }
    }
  }
  const exportNode = ast.program.body.find((node) => node.type === "ExportDefaultDeclaration");
  const entry = unwrapParens(exportNode?.declaration);
  const entryImport =
    entry?.type === "CallExpression" && entry.callee.type === "Identifier"
      ? imports.get(entry.callee.name)
      : undefined;
  if (
    entry?.type !== "CallExpression" ||
    entry.callee.type !== "Identifier" ||
    entryImport?.name !== "defineScript" ||
    !isAllowedScriptSource(entryImport.source, filename, options) ||
    entry.arguments.length !== 1
  ) {
    fail(entry ?? exportNode, "Expected imported defineScript call from Broto manifest module");
  }

  const configNode = unwrapParens(entry.arguments[0]);
  const fields = properties(configNode);
  for (const key of fields.keys()) {
    if (!["id", "name", "version", "namespace", "runAt", "exclude", "requires", "matches", "capabilities", "setup"].includes(key)) {
      fail(fields.get(key), "Unknown manifest field " + key);
    }
  }
  for (const required of ["id", "matches", "capabilities", "setup"]) {
    if (!fields.has(required)) fail(configNode, "Missing manifest field " + required);
  }

  const id = literal(fields.get("id"));
  const matches = literal(fields.get("matches"));
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]*$/.test(id)) fail(fields.get("id"), "Invalid ID");
  if (
    !Array.isArray(matches) ||
    !matches.length ||
    matches.some((value) => typeof value !== "string" || !MATCH_PATTERN_RE.test(value))
  ) {
    fail(fields.get("matches"), "Invalid matches");
  }
  const setup = unwrapParens(fields.get("setup"));
  if (!["ArrowFunctionExpression", "FunctionExpression"].includes(setup?.type))
    fail(setup ?? configNode, "Expected setup function");
  const capabilities = [...properties(fields.get("capabilities"))].map(([key, rawNode]) => {
    if (["id", "signal", "__proto__"].includes(key)) fail(rawNode, "Reserved context key " + key);
    const node = unwrapParens(rawNode);
    const factoryImport =
      node?.type === "CallExpression" && node.callee.type === "Identifier"
        ? imports.get(node.callee.name)
        : undefined;
    if (
      node?.type !== "CallExpression" ||
      node.callee.type !== "Identifier" ||
      !factoryImport ||
      !isAllowedCapabilitySource(factoryImport.source, filename, options)
    ) {
      fail(node ?? rawNode, "Expected imported capability factory");
    }
    return { key, ...factoryImport, options: node.arguments.map(literal) };
  });
  const metadata = {};
  for (const key of ["name", "version", "namespace", "runAt"]) {
    if (fields.has(key)) {
      const value = literal(fields.get(key));
      if (typeof value !== "string" || /[\r\n]/.test(value))
        fail(fields.get(key), "Expected single-line string " + key);
      metadata[key] = value;
    }
  }
  if (metadata.runAt && !["document-start", "document-end", "document-idle"].includes(metadata.runAt)) fail(fields.get("runAt"), "Invalid runAt");
  if (fields.has("exclude")) {
    const exclude = literal(fields.get("exclude"));
    if (!Array.isArray(exclude) || exclude.some(value => typeof value !== "string" || !MATCH_PATTERN_RE.test(value))) fail(fields.get("exclude"), "Invalid excludes");
    metadata.exclude = exclude;
  }
  if (fields.has("requires")) {
    const requires = literal(fields.get("requires"));
    // Explicit side-effect @require only; module externals remain forbidden.
    if (!Array.isArray(requires) || new Set(requires).size !== requires.length || requires.some(value =>
      typeof value !== "string" || !/^https:\/\/raw\.githubusercontent\.com\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\/[a-f0-9]{40}\/[a-zA-Z0-9_./-]+\.js$/.test(value) ||
      new URL(value).href !== value || value.split("/").includes("..")
    )) fail(fields.get("requires"), "Expected unique immutable HTTPS @require URLs pinned to a Git commit");
    metadata.requires = requires;
  }
  return { id, matches, ...metadata, capabilities };
}
