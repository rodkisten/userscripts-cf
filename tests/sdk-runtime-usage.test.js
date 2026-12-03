import { describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { analyzeSDKRuntimeUsage } from "../build/sdk-runtime-usage.mjs";
import { analyzeRuntimeGraph } from "../build/runtime-graph.mjs";

describe("Broto SDK capability analysis", () => {
  it("recognizes React UI and a named context alias without promoting log to a feature", () => {
    const source =
      'import { defineScript } from "@/runtime/broto/sdk.js";' +
      'export default defineScript({id:"demo",setup({ctx:runtime,ui,log}) {' +
      'ui.mount(null); log.info("ok"); runtime.storage.get("key");' +
      'runtime.http.get("/api"); }});';
    const result = analyzeSDKRuntimeUsage(source, "index.tsx");
    expect(result.features).toEqual(["http", "storage", "ui"]);
    expect(result.paths).toContain("ui.mountReact");
    expect(result.dynamic).toBe(false);
    expect(result.sdkEntry).toBe(true);
  });

  it("supports typed external setup and does not treat watch/log as React", () => {
    const source =
      'import type { BrotoScriptContext } from "@/runtime/broto/sdk.js";' +
      'export function setup({ctx,watch,log}:BrotoScriptContext) {' +
      'watch(() => {}); log.info("started"); ctx.storage.get("key"); }';
    const result = analyzeSDKRuntimeUsage(source, "setup.tsx");
    expect(result.features).toEqual(["storage"]);
    expect(result.typedSetup).toBe(true);
    expect(result.dynamic).toBe(false);
  });

  it("falls back safely for escaped SDK contexts", () => {
    const source =
      'import { defineScript } from "@/runtime/broto/sdk.js";' +
      'export default defineScript({ id:"demo",setup(context) { use(context); } });';
    expect(analyzeSDKRuntimeUsage(source, "index.tsx").dynamic).toBe(true);
  });

  it("keeps legacy modules and unrelated setup functions outside SDK inference", () => {
    expect(analyzeSDKRuntimeUsage('export default { init(ctx) { ctx.menu.open(); } };').features).toEqual([]);
    expect(analyzeSDKRuntimeUsage('function setup({ui}) { ui.mount(null); }').features).toEqual([]);
  });

  it("does not traverse type-only imports; still follows runtime imports", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "sdk-graph-"));
    try {
      await fs.writeFile(
        path.join(root, "entry.ts"),
        'import type { Missing } from "./nonexistent.js";' +
          'export { type Shape } from "./missing-again.js";' +
          'import { helper, type Other } from "./real.js"; helper();',
      );
      await fs.writeFile(path.join(root, "real.ts"), "export const helper = () => 1;");
      const graph = await analyzeRuntimeGraph("entry.ts", { root });
      expect(graph.files).toEqual(["entry.ts", "real.ts"]);
      expect(graph.dynamic).toBe(false);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it("infers imported typed SDK setup without following adapter internals", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "sdk-graph-"));
    try {
      const sdkDir = path.join(root, "src/runtime/broto");
      await fs.mkdir(sdkDir, { recursive: true });
      await fs.writeFile(
        path.join(sdkDir, "sdk.ts"),
        'export function defineScript(value) { return value; }' +
          'function internal(ctx) { someHelper(ctx); }',
      );
      await fs.writeFile(
        path.join(root, "entry.tsx"),
        'import { defineScript } from "@/runtime/broto/sdk.js";' +
          'import { setup } from "./setup.js";' +
          'export default defineScript({ id:"demo",setup });',
      );
      await fs.writeFile(
        path.join(root, "setup.tsx"),
        'import type { BrotoScriptContext } from "@/runtime/broto/sdk.js";' +
          'export function setup({ctx,ui}:BrotoScriptContext) {' +
          'ctx.storage.get("x"); ui.mount(null); }',
      );
      const graph = await analyzeRuntimeGraph("entry.tsx", { root });
      expect(graph.features).toContain("storage");
      expect(graph.features).toContain("ui");
      expect(graph.paths).toContain("ui.mountReact");
      expect(graph.dynamic).toBe(false);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it("retains the full runtime when imported setup has no verifiable SDK signature", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "sdk-graph-"));
    try {
      await fs.mkdir(path.join(root, "src/runtime/broto"), { recursive: true });
      await fs.writeFile(
        path.join(root, "src/runtime/broto/sdk.ts"),
        "export function defineScript(value) { return value; }",
      );
      await fs.writeFile(
        path.join(root, "entry.ts"),
        'import { defineScript } from "@/runtime/broto/sdk.js";' +
          'import { setup } from "./setup.js";' +
          'export default defineScript({ id:"demo",setup });',
      );
      await fs.writeFile(path.join(root, "setup.ts"), "export function setup(input) { use(input); }");
      const graph = await analyzeRuntimeGraph("entry.ts", { root });
      expect(graph.dynamic).toBe(true);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
