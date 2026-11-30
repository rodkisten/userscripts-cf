import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";
import tailwindcss from "@tailwindcss/vite";
import { runtimeHelpers } from "./build/runtime-helpers.mjs";
import { rodAstPlugin } from "./build/rod-ast.mjs";
import { inlineCSSModules } from "./build/css-modules.mjs";
import { inlineSVG } from "./build/svg.mjs";
import { stylesPipeline } from "./build/styles.mjs";
import scripts from "./build/userscript-manifests.mjs";

const resolve = {
  alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
};

const runtime = [
  "react-runtime-context",
  "runtime-cleanup-scope",
  "runtime-clipboard",
  "runtime-dom-http",
  "runtime-gm-storage",
  "runtime-network-interceptors",
  "runtime-portal-registry",
];

const compiler = [
  "rod-ast",
  "runtime-events-transform",
  "runtime-graph",
  "runtime-helpers",
  "runtime-modular",
];

const tooling = [
  "config-assets",
  "pr-ci-scope",
  "runtime-react-only-guard",
  "runtime-react-root-audit",
];

const project = (name: string, names: string[]) => ({
  resolve,
  test: {
    name,
    include: names.map((file) => `tests/${file}.test.{js,mjs,ts}`),
  },
});

// React-only: no Solid compiler, runtime detection, or compatibility layer.
export default defineConfig({
  resolve,
  publicDir: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [
    ...(process.env.ROD_AST === "1" ? [rodAstPlugin({ strict: true })] : []),
    tailwindcss(),
    runtimeHelpers(),
    inlineCSSModules(),
    inlineSVG(),
  ],
  css: {
    transformer: "postcss",
    postcss: { plugins: stylesPipeline() },
    lightningcss: { targets: { safari: 15 << 16 } },
  },
  build: {
    // Browser IIFEs intentionally bundle client-only React dependencies.
    // Their "use client" marker has no meaning outside an RSC server boundary.
    rollupOptions: {
      onwarn(warning, defaultHandler) {
        if (
          warning.code === "MODULE_LEVEL_DIRECTIVE" &&
          /use client/.test(warning.message) &&
          /node_modules[/\\](?:@radix-ui|sonner)[/\\]/.test(warning.id ?? "")
        )
          return;
        defaultHandler(warning);
      },
    },
    target: "safari15",
    minify: false,
    cssMinify: "lightningcss",
    sourcemap: false,
    cssCodeSplit: false,
    lib: {
      name: "UserscriptsCF",
      formats: ["iife"],
      fileName: () => "runtime.js",
    },
  },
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
  lint: {
    plugins: ["typescript", "unicorn", "oxc"],
    categories: {
      correctness: "error",
    },
  },
  fmt: {
    printWidth: 80,
  },
});
