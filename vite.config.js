import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { runtimeHelpers } from "./build/runtime-helpers.mjs";
import { rodAstPlugin } from "./build/rod-ast.mjs";
import { inlineCSSModules } from "./build/css-modules.mjs";
import { inlineSVG } from "./build/svg.mjs";
import { stylesPipeline } from "./build/styles.mjs";
import { fileBanners } from "./build/file-banners.mjs";

// React-only: no Solid compiler, runtime detection, or compatibility layer.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  publicDir: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [
    ...(process.env.ROD_AST === "1" ? [rodAstPlugin({ strict: true })] : []),
    tailwindcss(),
    runtimeHelpers(),
    inlineCSSModules(),
    inlineSVG(),
    // Roda por último no pipeline para envolver o código final de cada módulo
    fileBanners({ ignoreNodeModules: true }),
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
});
