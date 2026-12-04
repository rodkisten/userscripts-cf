import { expect, it } from "vitest";
import { compileBrotoScript, generateBrotoEntrypoint } from "../build/broto-compile.mjs";
const registry = [{ id: "dom", source: "src/runtime/broto/capabilities/dom", name: "dom" }];
it("canonicalizes alias and relative factory imports", () => {
  for (const prefix of ["@/runtime", "../../runtime"]) {
    const source = 'import { defineScript } from "' + prefix + '/broto/capabilities/manifest.js"; import { dom as d } from "' + prefix + '/broto/capabilities/dom.js"; export default defineScript({ id: "pilot", matches: ["https://example.com/*"], capabilities: { dom: d() }, setup() {} });';
    expect(compileBrotoScript(source, "src/userscripts/pilot/index.ts", registry).resolved).toEqual(["dom"]);
  }
});
it("generates only the selected entry and minimal manifest runtime imports", () => {
  const code = generateBrotoEntrypoint("/src/pilot.ts", "/src/manifest.ts");
  expect(code).toContain('import manifest from "/src/pilot.ts"');
  expect(code).toContain('import { startScript } from "/src/manifest.ts"');
  expect(code).not.toContain("runtime-react");
  expect(() => generateBrotoEntrypoint("bad\nentry", "runtime")).toThrow("E140");
});
