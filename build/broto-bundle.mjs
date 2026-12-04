import path from "node:path";
import { build } from "vite";
import { generateBrotoEntrypoint } from "./broto-compile.mjs";

export function auditBrotoOutput(output, forbidden = []) {
  if (output.length !== 1 || output[0].type !== "chunk") throw new Error("BROTO E150: Expected one self-contained JavaScript chunk; received " + JSON.stringify(output.map(item => ({ type: item.type, fileName: item.fileName }))));
  const chunk = output[0];
  if (chunk.imports.length || chunk.dynamicImports.length || chunk.referencedFiles?.length || chunk.implicitlyLoadedBefore?.length) throw new Error("BROTO E151: External imports are forbidden");
  const modules = Object.entries(chunk.modules).filter(([, info]) => info.renderedLength > 0).map(([id, info]) => ({ id: id.replaceAll("\\", "/"), renderedBytes: info.renderedLength }));
  for (const module of modules) {
    if (forbidden.some(pattern => pattern.test(module.id))) throw new Error("BROTO E152: Forbidden retained module " + module.id);
  }
  return { code: chunk.code, bytes: Buffer.byteLength(chunk.code), modules };
}

export async function bundleBrotoScript(root, entry, { forbidden = [] } = {}) {
  const virtual = "\0broto-strict-entry";
  const code = generateBrotoEntrypoint(path.resolve(root, entry), path.resolve(root, "src/runtime/broto/capabilities/browser.ts"));
  const result = await build({
    root, configFile: path.join(root, "vite.config.js"),
    plugins: [{ name: "broto-strict-entry", resolveId(id) { if (id === "broto-strict-entry" || id === path.resolve(root, "broto-strict-entry")) return virtual; }, load(id) { if (id === virtual) return code; } }],
    build: { write: false, target: "safari15", lib: { entry: "broto-strict-entry", name: "BrotoScript", formats: ["iife"] }, rollupOptions: { output: [{ format: "iife", name: "BrotoScript", codeSplitting: false, entryFileNames: "runtime.js" }] } },
  });
  const boundaries = [/\/src\/core\/runtime(?:-react)?\.(?:ts|tsx)$/];
  const relative = path.relative(root, path.resolve(root, entry)).replaceAll("\\", "/");
  const script = /^src\/userscripts\/([a-z0-9-]+)\//.exec(relative)?.[1];
  if (script) boundaries.push(new RegExp("/src/userscripts/(?!"+script+"/)"));
  return auditBrotoOutput((Array.isArray(result) ? result : [result]).flatMap(item => item.output), [...boundaries, ...forbidden]);
}
