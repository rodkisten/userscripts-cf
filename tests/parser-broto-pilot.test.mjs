import { expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { compileBrotoScript } from "../build/broto-compile.mjs";
import { bundleBrotoScript } from "../build/broto-bundle.mjs";
import { brotoRegistry } from "../build/broto-default-registry.mjs";
import { gzipSync, brotliCompressSync } from "node:zlib";

it("builds a real Safari IIFE without unrelated runtime dependencies", async () => {
  const entry = "tests/fixtures/broto/pilot.ts";
  const manifest = compileBrotoScript(await readFile(entry, "utf8"), entry, brotoRegistry);
  expect(manifest.resolved).toEqual(["dom"]);
  expect(manifest.grants).toEqual([]);
  const bundle = await bundleBrotoScript(process.cwd(), entry, {
    forbidden: [/node_modules/, /src\/core\/runtime/, /rod-dock/, /runtime\/vendor/],
  });
  expect(bundle.bytes).toBeGreaterThan(0);
  expect(bundle.bytes).toBeLessThan(30000);
  console.info("BROTO_PILOT_FOOTPRINT", JSON.stringify({ bytes: bundle.bytes, gzip: gzipSync(bundle.code).length, brotli: brotliCompressSync(bundle.code).length, modules: bundle.modules }));
}, 60000);
