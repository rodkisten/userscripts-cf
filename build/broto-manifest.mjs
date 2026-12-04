import { parse } from "@babel/parser";

function fail(node, message) {
  const loc = node?.loc?.start;
  throw new Error("BROTO E120: " + message + (loc ? " at " + loc.line + ":" + (loc.column + 1) : ""));
}

function properties(node) {
  if (node?.type !== "ObjectExpression") fail(node, "Expected literal object");
  const result = new Map();
  for (const prop of node.properties) {
    if (prop.computed || !["ObjectProperty", "ObjectMethod"].includes(prop.type)) fail(prop, "Computed keys and spreads are not supported");
    const key = prop.key.name ?? prop.key.value;
    if (typeof key !== "string" || result.has(key)) fail(prop, "Invalid or duplicate key");
    result.set(key, prop.type === "ObjectMethod" ? prop : prop.value);
  }
  return result;
}

function literal(node) {
  if (["StringLiteral", "BooleanLiteral", "NumericLiteral"].includes(node?.type)) return node.value;
  if (node?.type === "NullLiteral") return null;
  if (node?.type === "ArrayExpression") return node.elements.map(literal);
  if (node?.type === "ObjectExpression") return Object.fromEntries([...properties(node)].map(([key, value]) => [key, literal(value)]));
  fail(node, "Expected static literal");
}

export function parseBrotoManifest(source, filename = "manifest.tsx") {
  const ast = parse(source, { sourceType: "module", sourceFilename: filename, plugins: ["typescript", "jsx"] });
  const imports = new Map();
  for (const node of ast.program.body) {
    if (node.type !== "ImportDeclaration" || node.importKind === "type") continue;
    for (const spec of node.specifiers) {
      if (spec.type === "ImportSpecifier" && spec.importKind !== "type") imports.set(spec.local.name, { source: node.source.value, name: spec.imported.name ?? spec.imported.value });
    }
  }
  const entry = ast.program.body.find(node => node.type === "ExportDefaultDeclaration")?.declaration;
  if (entry?.type !== "CallExpression" || entry.callee.type !== "Identifier" || imports.get(entry.callee.name)?.name !== "defineScript" || entry.arguments.length !== 1) fail(entry, "Expected imported defineScript call");
  const fields = properties(entry.arguments[0]);
  for (const key of fields.keys()) if (!["id", "name", "version", "matches", "capabilities", "setup"].includes(key)) fail(fields.get(key), "Unknown manifest field " + key);
  const id = literal(fields.get("id"));
  const matches = literal(fields.get("matches"));
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]*$/.test(id)) fail(fields.get("id"), "Invalid ID");
  if (!Array.isArray(matches) || !matches.length || matches.some(value => typeof value !== "string" || !value)) fail(fields.get("matches"), "Invalid matches");
  const setup = fields.get("setup");
  if (!["ObjectMethod", "ArrowFunctionExpression", "FunctionExpression"].includes(setup?.type)) fail(setup, "Expected setup function");
  const capabilities = [...properties(fields.get("capabilities"))].map(([key, node]) => {
    if (["id", "signal"].includes(key)) fail(node, "Reserved context key " + key);
    if (node.type !== "CallExpression" || node.callee.type !== "Identifier" || !imports.has(node.callee.name)) fail(node, "Expected imported capability factory");
    return { key, ...imports.get(node.callee.name), options: node.arguments.map(literal) };
  });
  const metadata = {};
  for (const key of ["name", "version"]) if (fields.has(key)) {
    const value = literal(fields.get(key));
    if (typeof value !== "string") fail(fields.get(key), "Expected string " + key);
    metadata[key] = value;
  }
  return { id, matches, ...metadata, capabilities };
}
