import { parse } from "@babel/parser";

// Read static SDK metadata without executing userscript code at build time.
export function readSDKManifest(source, folder) {
  const ast = parse(source, { sourceType: "module", plugins: ["typescript", "jsx"] });
  const imported = new Set();
  for (const node of ast.program.body) {
    if (node.type !== "ImportDeclaration" || !/\/broto\/sdk\.js$/.test(node.source.value)) continue;
    for (const specifier of node.specifiers) {
      if (specifier.type === "ImportSpecifier" && specifier.imported.name === "defineScript")
        imported.add(specifier.local.name);
    }
  }
  const declaration = ast.program.body.find((node) => node.type === "ExportDefaultDeclaration")?.declaration;
  if (declaration?.type !== "CallExpression" || !imported.has(declaration.callee?.name)) return null;
  const config = declaration.arguments[0];
  if (config?.type !== "ObjectExpression") throw Error("Expected literal defineScript config: " + folder);
  const get = (key) =>
    config.properties.find(
      (prop) => prop.type === "ObjectProperty" && !prop.computed && (prop.key.name ?? prop.key.value) === key,
    )?.value;
  const metadata = get("metadata");
  if (!metadata) return null;
  function literal(node) {
    if (["StringLiteral", "BooleanLiteral", "NumericLiteral"].includes(node?.type)) return node.value;
    if (node?.type === "NullLiteral") return null;
    if (node?.type === "ArrayExpression") return node.elements.map(literal);
    if (node?.type === "ObjectExpression") {
      return Object.fromEntries(
        node.properties.map((prop) => {
          if (prop.type !== "ObjectProperty" || prop.computed)
            throw Error("SDK metadata must be static: " + folder);
          return [prop.key.name ?? prop.key.value, literal(prop.value)];
        }),
      );
    }
    throw Error("SDK metadata must be static: " + folder);
  }
  const id = literal(get("id"));
  if (id !== folder) throw Error("SDK ID must match folder: " + folder);
  const result = literal(metadata);
  if (
    !result ||
    typeof result !== "object" ||
    Array.isArray(result) ||
    !Array.isArray(result.matches) ||
    !result.matches.length
  )
    throw Error("SDK metadata requires matches: " + folder);
  if ("id" in result || "entry" in result) throw Error("SDK metadata cannot override id or entry: " + folder);
  return { ...result, id };
}
