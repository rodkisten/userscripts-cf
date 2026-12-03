import ts from "typescript";
import { analyzeRuntimeUsage } from "./runtime-usage.mjs";

/**
 * Analisa apenas contratos de setup do Broto. Não executa o código do userscript.
 * O código do adaptador SDK não deve contar como uma demanda por features do consumidor.
 */
export function analyzeSDKRuntimeUsage(source, filename = "entry.tsx") {
  const file = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  const defineNames = new Set();
  const contextTypes = new Set();
  const features = new Set();
  const paths = new Set();
  let dynamic = false;
  let externalSetup = false;
  let typedSetup = false;
  let sdkEntry = false;

  for (const node of file.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) {
      continue;
    }
    if (!/\/broto\/sdk\.(?:js|ts)$/.test(node.moduleSpecifier.text)) {
      continue;
    }
    const imports = node.importClause?.namedBindings;
    if (!imports || !ts.isNamedImports(imports)) {
      continue;
    }
    for (const specifier of imports.elements) {
      const importedName = specifier.propertyName?.text ?? specifier.name.text;
      if (importedName === "defineScript" && !specifier.isTypeOnly) {
        defineNames.add(specifier.name.text);
      }
      if (importedName === "BrotoScriptContext") {
        contextTypes.add(specifier.name.text);
      }
    }
  }

  const analyzeSetup = (fn) => {
    const parameter = fn.parameters[0];
    if (!parameter) {
      return;
    }
    if (!ts.isObjectBindingPattern(parameter.name)) {
      // Unknown property access or an escaped SDK object cannot be tree-shaken safely.
      dynamic = true;
      return;
    }
    for (const element of parameter.name.elements) {
      if (element.dotDotDotToken) {
        dynamic = true;
        continue;
      }
      const key = element.propertyName ?? element.name;
      if (!ts.isIdentifier(key) && !ts.isStringLiteralLike(key)) {
        dynamic = true;
        continue;
      }
      if (key.text === "ui") {
        // ui.mount wraps the shared React root; the Vanilla runtime cannot serve it.
        features.add("ui");
        paths.add("ui.mountReact");
      }
      if (key.text !== "ctx") {
        continue;
      }
      if (!ts.isIdentifier(element.name) || !fn.body) {
        dynamic = true;
        continue;
      }
      const alias = element.name.text;
      const body = ts.isBlock(fn.body)
        ? fn.body.getText(file)
        : "{ return (" + fn.body.getText(file) + "); }";
      const usage = analyzeRuntimeUsage(
        "function __broto_context(" + alias + ") " + body,
        filename,
        { contextIdentifier: alias, includePaths: true },
      );
      for (const feature of usage.features) {
        features.add(feature);
      }
      for (const capabilityPath of usage.paths ?? []) {
        paths.add(capabilityPath);
      }
      dynamic ||= usage.dynamic;
    }
  };

  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      defineNames.has(node.expression.text)
    ) {
      sdkEntry = true;
      const definition = node.arguments[0];
      if (!definition || !ts.isObjectLiteralExpression(definition)) {
        dynamic = true;
      } else {
        const setup = definition.properties.find(
          (property) =>
            (ts.isMethodDeclaration(property) || ts.isPropertyAssignment(property)) &&
            property.name &&
            ((ts.isIdentifier(property.name) && property.name.text === "setup") ||
              (ts.isStringLiteralLike(property.name) && property.name.text === "setup")),
        );
        if (!setup) {
          dynamic = true;
        } else if (ts.isMethodDeclaration(setup)) {
          analyzeSetup(setup);
        } else if (
          ts.isArrowFunction(setup.initializer) ||
          ts.isFunctionExpression(setup.initializer)
        ) {
          analyzeSetup(setup.initializer);
        } else {
          // A implementação pode estar num arquivo importado. O grafo resolve imports
          // e exige pelo menos uma assinatura BrotoScriptContext verificável.
          externalSetup = true;
        }
      }
    }
    if (ts.isFunctionLike(node)) {
      const parameter = node.parameters?.[0];
      const type = parameter?.type;
      if (
        type &&
        ts.isTypeReferenceNode(type) &&
        ts.isIdentifier(type.typeName) &&
        contextTypes.has(type.typeName.text)
      ) {
        typedSetup = true;
        analyzeSetup(node);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);

  return {
    features: [...features].sort(),
    paths: [...paths].sort(),
    dynamic,
    sdkEntry,
    externalSetup,
    typedSetup,
  };
}
