import path from "node:path";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { build } from "vite";

// Initial allowlist: independent Prettier entrypoints only.
// React and CodeMirror require a shared identity across their entire graph.
const allowed =
  /^prettier\/(?:standalone|plugins\/(?:babel|estree|typescript|markdown|html|postcss|yaml|graphql|acorn|angular|flow|meriyah|glimmer))(?:\.mjs)?$/;
const globalName = (id) => "__rodVendor_" + createHash("sha256").update(id).digest("hex").slice(0, 16);

export function createVendorPlan() {
  const imports = new Set();
  return {
    imports,
    external(id) {
      if (!allowed.test(id)) return false;
      imports.add(id);
      return true;
    },
    globals(id) {
      return "globalThis." + globalName(id);
    },
  };
}

const builds = new Map();
export async function publishVendors(root, out, baseURL, plan) {
  const urls = [];
  const manifest = [];
  for (const id of [...plan.imports].sort()) {
    const key = JSON.stringify([root, out, id]);
    if (!builds.has(key)) {
      builds.set(
        key,
        (async () => {
          const name = globalName(id);
          const entry = "\0rod-vendor-entry";
          const graph = new Map();
          const result = await build({
            root,
            configFile: false,
            publicDir: false,
            logLevel: "warn",
            plugins: [
              {
                name: "rod-vendor-entry",
                generateBundle() {
                  for (const moduleId of this.getModuleIds()) {
                    const info = this.getModuleInfo(moduleId);
                    if (!info) continue;
                    const normalize = (value) => path.isAbsolute(value) ? path.relative(root, value).split(path.sep).join("/") : value;
                    graph.set(normalize(moduleId), {
                      imports: info.importedIds.map(normalize).sort(),
                      dynamicImports: info.dynamicallyImportedIds.map(normalize).sort(),
                    });
                  }
                },
                resolveId(source) {
                  return source === "rod-vendor-entry" ? entry : null;
                },
                load(source) {
                  if (source === entry)
                    return (
                      "export * from " +
                      JSON.stringify(id) +
                      "; export { default } from " +
                      JSON.stringify(id) +
                      ";"
                    );
                },
              },
            ],
            build: {
              write: false,
              target: "safari15",
              minify: true,
              sourcemap: false,
              lib: { entry: "rod-vendor-entry", name, formats: ["iife"] },
            },
          });
          const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output);
          if (outputs.length !== 1 || outputs[0].type !== "chunk")
            throw new Error("Unexpected vendor output: " + id);
          const code = outputs[0].code + "\nglobalThis." + name + " = " + name + ";\n";
          const hash = createHash("sha256").update(code).digest("hex");
          const file = id.replaceAll("/", "-") + "." + hash + ".js";
          await fs.mkdir(path.join(out, "vendor"), { recursive: true });
          await fs.writeFile(path.join(out, "vendor", file), code);
          return { id, file, sha256: hash, bytes: Buffer.byteLength(code), global: name, graph: Object.fromEntries([...graph].sort(([a], [b]) => a.localeCompare(b))) };
        })().catch((error) => {
          builds.delete(key);
          throw error;
        }),
      );
    }
    const artifact = await builds.get(key);
    const url = baseURL.replace(/\/+$/, "") + "/vendor/" + artifact.file;
    urls.push(url);
    manifest.push({ ...artifact, url });
  }
  return { urls, manifest };
}
