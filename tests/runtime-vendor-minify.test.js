import { expect, it } from "vitest";
import { isVendorModule, vendorMinify } from "../build/vendor-minify.mjs";

it("only minifies actual dependency path segments", () => {
  expect(isVendorModule("/repo/node_modules/.pnpm/pkg/node_modules/pkg/index.js")).toBe(true);
  expect(isVendorModule("C:\\repo\\node_modules\\pkg\\index.mjs")).toBe(true);
  expect(isVendorModule("/repo/src/node_modules_backup/index.js")).toBe(false);
  expect(isVendorModule("/repo/src/runtime/index.ts")).toBe(false);
  expect(isVendorModule("\0virtual/node_modules/pkg/index.js")).toBe(false);
});

it("preserves local source and compresses dependency modules", async () => {
  const plugin = vendorMinify();
  const source =
    "export function addNumbers(firstNumber, secondNumber) { return firstNumber + secondNumber; }";
  expect(await plugin.transform(source, "/repo/src/local.js")).toBeNull();
  const result = await plugin.transform(source, "/repo/node_modules/pkg/index.js");
  expect(result.code.length).toBeLessThan(source.length);
  expect(result.code).toContain("addNumbers");
});
