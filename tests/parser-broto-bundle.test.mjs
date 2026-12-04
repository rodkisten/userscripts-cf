import { expect, it } from "vitest";
import { auditBrotoOutput } from "../build/broto-bundle.mjs";
const chunk = { type: "chunk", code: "(()=>{})()", imports: [], dynamicImports: [], modules: { "/src/pilot.ts": { renderedLength: 10 }, "/node_modules/react/index.js": { renderedLength: 0 } } };
it("audits retained modules rather than merely traversed imports", () => {
  expect(auditBrotoOutput([chunk], [/node_modules\/react/]).modules).toEqual([{ id: "/src/pilot.ts", renderedBytes: 10 }]);
  expect(() => auditBrotoOutput([{ ...chunk, modules: { "/node_modules/react/index.js": { renderedLength: 1 } } }], [/node_modules\/react/])).toThrow("E152");
});
it("rejects extra assets and external imports", () => {
  expect(() => auditBrotoOutput([chunk, { type: "asset" }])).toThrow("E150");
  expect(() => auditBrotoOutput([{ ...chunk, dynamicImports: ["remote"] }])).toThrow("E151");
  expect(() => auditBrotoOutput([{ ...chunk, imports: ["remote"] }])).toThrow("E151");
  expect(auditBrotoOutput([{ ...chunk, fileName: "runtime.js", dynamicImports: ["runtime.js"] }]).bytes).toBeGreaterThan(0);
  expect(() => auditBrotoOutput([{ ...chunk, fileName: "runtime.js", dynamicImports: ["runtime.js"], code: 'import("runtime.js")' }])).toThrow("E151");
  expect(() => auditBrotoOutput([{ ...chunk, code: 'export const a = 1' }])).toThrow("E153");
});
