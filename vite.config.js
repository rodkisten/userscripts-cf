import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";

export function stripApiDocs(code) {
  const ast = parse(code, { sourceType: "unambiguous", plugins: ["typescript", "jsx"] });
  const docs = (ast.comments ?? []).filter(
    (comment) =>
      comment.type === "CommentBlock" &&
      comment.value.startsWith("*") &&
      !/@(?:license|preserve|copyright)\b|SPDX-License-Identifier/i.test(comment.value),
  );
  for (const comment of docs.reverse())
    code =
      code.slice(0, comment.start) +
      code.slice(comment.start, comment.end).replace(/[^\r\n]/g, "") +
      code.slice(comment.end);
  return code;
}

function stripLocalApiDocs() {
  const root = fileURLToPath(new URL("./src/runtime/broto/", import.meta.url));
  return {
    name: "rod-strip-local-api-docs",
    enforce: "pre",
    transform(code, id) {
      const filename = id.split("?")[0];
      if (!filename.startsWith(root) || !/\.(?:ts|tsx)$/.test(filename)) return null;
      return { code: stripApiDocs(code), map: null };
    },
  };
}
import { defineConfig, transformWithOxc } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { runtimeHelpers } from "./build/runtime-helpers.mjs";
import { rodDiagnosticsPlugin } from "./build/rod-diagnostics.mjs";
import { rodAstPlugin } from "./build/rod-ast.mjs";
import { inlineCSSModules } from "./build/css-modules.mjs";
import { inlineSVG } from "./build/svg.mjs";
import { stylesPipeline } from "./build/styles.mjs";
import { fileBanners } from "./build/file-banner.mjs";

// Compact dependencies before linking; keep application modules readable.
function minifyDependencies() {
  return {
    name: "rod-minify-dependencies",
    enforce: "post",
    async transform(code, id) {
      const filename = id.split("?")[0];
      if (id.startsWith("\0") || !/[/\\]node_modules[/\\]/.test(filename)) return null;
      if (!/\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/.test(filename)) return null;
      return transformWithOxc(code, filename, {
        target: "safari15",
        minify: {
          compress: process.env.ROD_DEP_MINIFY === "1",
          mangle: process.env.ROD_DEP_MINIFY === "1",
          whitespace: true,
        },
        sourcemap: true,
      });
    },
  };
}

// React-only: no Solid compiler, runtime detection, or compatibility layer.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  publicDir: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [
    ...(process.env.ROD_AST === "1" ? [rodAstPlugin({ strict: true })] : []),
    ...(process.env.ROD_STRIP_API_DOCS === "1" ? [stripLocalApiDocs()] : []),
    tailwindcss(),
    rodDiagnosticsPlugin(),
    runtimeHelpers(),
    inlineCSSModules(),
    inlineSVG(),
    // Roda por último no pipeline para envolver o código final de cada módulo
    minifyDependencies(),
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
