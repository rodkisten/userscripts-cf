import path from "node:path";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { build } from "vite";

// Initial allowlist: independent Prettier entrypoints only.
// React and CodeMirror require a shared identity across their entire graph.
const allowed =
  /^prettier\/(?:standalone|plugins\/(?:babel|estree|typescript|markdown|html|postcss|yaml|graphql|acorn|angular|flow|meriyah|glimmer))(?:\.mjs)?$/;
const globalName = (id) => "__rodVendor_" + createHash("sha256").update(id).digest("hex").slice(0, 16);

const reactPackage = /^(?:react(?:\/jsx(?:-dev)?-runtime)?|react-dom(?:\/client)?|scheduler)$/;
const editorPackage = /^(?:@codemirror|@lezer)\/[a-z0-9-]+$/;

export function groupVendorImports(imports) {
  const ids = [...new Set(imports)].sort();
  const editor = ids.filter((id) => editorPackage.test(id));
  const react = ids.filter((id) => reactPackage.test(id));
  return [
    ...ids
      .filter((id) => !editorPackage.test(id) && !reactPackage.test(id))
      .map((id) => ({ id, imports: [id] })),
    ...(react.length ? [{ id: "react", imports: react }] : []),
    ...(editor.length ? [{ id: "codemirror", imports: editor }] : []),
  ];
}

export function createVendorPlan({
  editor = false,
  typescript = false,
  react = false,
  utilities = false,
} = {}) {
  const imports = new Set();
  return {
    imports,
    external(id) {
      if (
        !allowed.test(id) &&
        !(editor && editorPackage.test(id)) &&
        !(typescript && id === "typescript") &&
        !(react && reactPackage.test(id)) &&
        !(utilities && id === "tailwind-merge")
      )
        return false;
      imports.add(id);
      return true;
    },
    assertNoEditorOverlap(moduleIds) {
      if (![...imports].some((id) => editorPackage.test(id))) return;
      const retained = [...moduleIds].filter((id) =>
        /(?:^|\/)node_modules\/(?:@codemirror|@lezer)\//.test(id.replaceAll("\\", "/")),
      );
      if (retained.length) throw new Error("RodVendor editor identity overlap: " + retained.join(", "));
    },
    assertNoReactOverlap(moduleIds) {
      if (![...imports].some((id) => reactPackage.test(id))) return;
      const retained = [...moduleIds].filter((id) =>
        /(?:^|\/)node_modules\/(?:react|react-dom|scheduler)\//.test(id.replaceAll("\\", "/")),
      );
      if (retained.length) throw new Error("RodVendor React identity overlap: " + retained.join(", "));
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
  for (const { id, imports } of groupVendorImports(plan.imports)) {
    const key = JSON.stringify([root, out, imports]);
    if (!builds.has(key)) {
      builds.set(
        key,
        (async () => {
          const name = globalName(JSON.stringify(imports));
          const entry = "\0rod-vendor-entry";
          const entryPath = path.resolve(root, "rod-vendor-entry.mjs");
          const graph = new Map();
          const result = await build({
            root,
            configFile: false,
            mode: "production",
            define: { "process.env.NODE_ENV": JSON.stringify("production") },
            publicDir: false,
            logLevel: "warn",
            plugins: [
              {
                name: "rod-vendor-entry",
                enforce: "pre",
                generateBundle() {
                  for (const moduleId of this.getModuleIds()) {
                    const info = this.getModuleInfo(moduleId);
                    if (!info) continue;
                    const normalize = (value) =>
                      path.isAbsolute(value) ? path.relative(root, value).split(path.sep).join("/") : value;
                    graph.set(normalize(moduleId), {
                      imports: info.importedIds.map(normalize).sort(),
                      dynamicImports: info.dynamicallyImportedIds.map(normalize).sort(),
                    });
                  }
                },
                resolveId(source) {
                  return source === entryPath || source === "rod-vendor-entry.mjs" || source === entry
                    ? entry
                    : null;
                },
                load(source) {
                  if (source === entry)
                    return imports
                      .map(
                        (specifier, index) =>
                          `import * as m${index} from ${JSON.stringify(specifier)}; export { m${index} };`,
                      )
                      .join("\n");
                },
              },
            ],
            build: {
              write: false,
              target: "safari15",
              minify: true,
              sourcemap: false,
              lib: { entry: entryPath, name, formats: ["iife"] },
            },
          });
          const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output);
          if (outputs.length !== 1 || outputs[0].type !== "chunk")
            throw new Error("Unexpected vendor output: " + id);
          if (outputs[0].imports.length || outputs[0].dynamicImports.length)
            throw new Error("RodVendor must be self-contained: " + id);
          const code =
            outputs[0].code +
            "\n" +
            imports
              .map((specifier, index) => `globalThis.${globalName(specifier)} = ${name}.m${index};`)
              .join("\n") +
            "\n";
          const hash = createHash("sha256").update(code).digest("hex");
          const file = id.replaceAll("/", "-") + "." + hash + ".js";
          await fs.mkdir(path.join(out, "vendor"), { recursive: true });
          await fs.writeFile(path.join(out, "vendor", file), code);
          return {
            id,
            imports,
            file,
            sha256: hash,
            bytes: Buffer.byteLength(code),
            globals: Object.fromEntries(imports.map((specifier) => [specifier, globalName(specifier)])),
            graph: Object.fromEntries([...graph].sort(([a], [b]) => a.localeCompare(b))),
          };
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
