import { describe, expect, it } from "vitest";
import { instrumentCaught } from "../build/rod-diagnostics.mjs";

const transform = (code) => instrumentCaught(code, "src/userscripts/rodx/test.js", "rodx");
describe("AST catch diagnostics", () => {
  it("preserves caught value and fallback result", () => {
    const code = transform("function run(value) { try { throw value; } catch (error) { return error; } }");
    const reports = [];
    const run = new Function("__rodReportCaught", code.replace(/\nimport .*;\n$/, "") + "\nreturn run;")(
      (...args) => reports.push(args),
    );
    const value = new Error("original");
    expect(run(value)).toBe(value);
    expect(reports).toEqual([[value, "rodx", expect.stringMatching(/test\.js:1:\d+$/)]]);
  });
  it("does not instrument files without catch bindings", () => {
    expect(transform("try { work(); } catch {}")).toBeNull();
    expect(transform("const value = 1;")).toBeNull();
  });
  it("avoids helper identifier collisions", () => {
    expect(transform("const __rodReportCaught = 1; try { work(); } catch (e) {}")).toContain(
      "__rodReportCaught_(e,",
    );
  });
  it("preserves directive prologues", () => {
    expect(transform('"use strict"; try { work(); } catch (e) {}')).toMatch(/^"use strict";/);
  });
});
