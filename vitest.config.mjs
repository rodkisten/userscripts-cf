import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import scripts from "./build/userscript-manifests.mjs";

const runtime = [
  "runtime-dom-query-diagnostics",
  "react-runtime-context",
  "runtime-cleanup-scope",
  "runtime-modular-compose",
  "runtime-clipboard",
  "runtime-dom-http",
  "runtime-diagnostics",
  "runtime-dock",
  "runtime-gm-storage",
  "runtime-network-interceptors",
  "runtime-portal-registry",
  "runtime-scope",
  "broto-lifecycle",
  "runtime-broto-capabilities",
  "runtime-broto-manifest",
  "runtime-broto-io",
  "runtime-broto-extra",
];
const compiler = [
  "dom-query-transform",
  "rod-ast",
  "runtime-events-transform",
  "runtime-graph",
  "runtime-helpers",
  "runtime-modular",
  "parser-broto-manifest",
  "parser-graph-parity",
  "parser-broto-registry",
  "parser-broto-compile",
  "parser-broto-bundle",
  "parser-broto-pilot",
  "parser-broto-artifact",
];
const tooling = [
  "config-assets",
  "pr-ci-scope",
  "runtime-react-only-guard",
  "runtime-react-root-audit",
  "runtime-vendor-compact",
  "runtime-rodmirror-viewport",
  "version-registry",
  "runtime-store",
];
const resolve = { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } };
const project = (name, names) => ({
  resolve,
  test: { name, include: names.map((file) => `tests/${file}.test.{js,mjs,ts}`) },
});

export default defineConfig({
  resolve,
  test: {
    projects: [
      project("runtime", runtime),
      project("compiler", compiler),
      project("tooling", tooling),
      project("runtime-integration", ["runtime"]),
      project("performance", ["runtime-startup-benchmark"]),
      ...scripts.map(({ id }) => ({
        resolve,
        test: {
          name: `userscripts:${id}`,
          include: [`tests/userscripts/${id}/**/*.test.{js,mjs,ts}`],
        },
      })),
    ],
  },
});
