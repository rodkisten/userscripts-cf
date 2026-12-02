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

/*
================================================================================
SUMÁRIO DO MÓDULO: Empacotador e Publicador de Vendors (RodVendor)
================================================================================
Este módulo gerencia a externalização, deduplicação e geração de bundles IIFE
autocontidos para dependências pesadas ou com requisito de identidade única
(React, CodeMirror e plugins standalone do Prettier) usadas nos userscripts.

1. Agrupamento de Imports (`groupVendorImports`):
   - Deduplica e ordena os especificadores coletados durante o build principal.
   - Mantém cada entrypoint permitido do Prettier como um grupo isolado.
   - Consolida todos os pacotes do ecossistema React (`react`, `react-dom`,
     `scheduler`) em um único bundle `"react"` e todos os pacotes
     `@codemirror/*` e `@lezer/*` em um único bundle `"codemirror"`,
     garantindo instância única (singleton) em tempo de execução.

2. Plano de Externalização (`createVendorPlan`):
   - Registra quais dependências devem ser marcadas como `external` no Rollup/Vite
     conforme as flags habilitadas (`editor`, `react`, `utilities`).
   - Mapeia cada import externo para uma variável global determinística em
     `globalThis.__rodVendor_<sha256_16chars>` (`globals(id)`).
   - Fornece verificações (`assertNoEditorOverlap`, `assertNoReactOverlap`) que
     falham o build caso algum módulo desses ecossistemas tenha vazado para o
     bundle principal em vez de ser externalizado.

3. Build e Publicação com Cache (`publishVendors`):
   - Para cada grupo gerado, executa um build Vite em modo produção (`safari15`,
     minificado, formato `iife`) usando um entrypoint virtual (`\0rod-vendor-entry`).
   - Valida que o chunk resultante seja único e 100% autocontido (sem imports
     externos ou dinâmicos residuais).
   - Anexa atribuições `globalThis.__rodVendor_<hash> = <bundle>.m<index>` ao
     final do código, calcula o SHA-256 completo do arquivo e grava em
     `<out>/vendor/<id>.<sha256>.js`.
   - Memoriza builds em andamento/concluídos em `builds` (Map em memória) por
     `(root, out, imports)` para evitar recompilações redundantes entre targets,
     retornando as URLs finais e o manifesto completo (hash, tamanho, globais e
     grafo de módulos).

================================================================================
EXEMPLOS DE INPUT E OUTPUT
================================================================================

--- Exemplo 1: Agrupamento de Imports (`groupVendorImports`) ---

Input:
  groupVendorImports([
    "prettier/standalone",
    "react",
    "react/jsx-runtime",
    "@codemirror/state",
    "@codemirror/view",
    "react",
  ]);

Output:
  [
    { id: "prettier/standalone", imports: ["prettier/standalone"] },
    { id: "react", imports: ["react", "react/jsx-runtime"] },
    { id: "codemirror", imports: ["@codemirror/state", "@codemirror/view"] },
  ]

--- Exemplo 2: Plano de Externalização (`createVendorPlan`) ---

Input:
  const plan = createVendorPlan({ react: true, editor: false, utilities: true });
  plan.external("react");          // true (registrado em plan.imports)
  plan.external("tailwind-merge"); // true (registrado em plan.imports)
  plan.external("@codemirror/view"); // false (editor: false)
  plan.globals("react");

Output:
  // plan.external("react") -> true
  // plan.external("tailwind-merge") -> true
  // plan.external("@codemirror/view") -> false
  // plan.globals("react") -> "globalThis.__rodVendor_a8b1c2d3e4f56789"

--- Exemplo 3: Publicação de Bundles (`publishVendors`) ---

Input:
  await publishVendors("/app", "/app/dist", "https://cdn.example.com/assets/", plan);

Output:
  // Arquivo gravado em:
  // /app/dist/vendor/react.<sha256>.js
  // Conteúdo final do bundle:
  //   var __rodVendor_... = (function() { ... })();
  //   globalThis.__rodVendor_<hash_react> = __rodVendor_....m0;
  //
  // Retorno da função:
  {
    urls: [
      "https://cdn.example.com/assets/vendor/react.<sha256>.js",
      "https://cdn.example.com/assets/vendor/tailwind-merge.<sha256>.js"
    ],
    manifest: [
      {
        id: "react",
        imports: ["react"],
        file: "react.<sha256>.js",
        sha256: "<sha256>",
        bytes: 14280,
        globals: { react: "__rodVendor_<hash_react>" },
        graph: { ... },
        url: "https://cdn.example.com/assets/vendor/react.<sha256>.js"
      },
      ...
    ]
  }
================================================================================
*/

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

export function createVendorPlan({ editor = false, react = false, utilities = false } = {}) {
  const imports = new Set();
  return {
    imports,
    external(id) {
      if (
        !allowed.test(id) &&
        !(editor && editorPackage.test(id)) &&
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
