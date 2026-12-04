import { test, expect } from "vitest";
import { collectModuleSpecifiers } from "../build/runtime-graph.mjs";

const fixtures = [
  'import type { T } from "./types"; import { type U, v } from "./mixed"; export { type X } from "./x"; export * from "./all";',
  'import "./side-effect"; export { x } from "./named"; const x = import("./lazy"); const y = import(`./template`); const z = import(name);',
  'const x = require("./common"); const y = require(`./template`); const z = require(name);',
  'import React from "react"; export const X = () => <div />;',
  'with (obj) { x = 1; } const m = require("./sloppy");',
];
for (const [index, source] of fixtures.entries()) {
  test("native graph parity " + index, () => {
    const run = (engine) => {
      const dynamic = new Set();
      const imports = collectModuleSpecifiers(source, "fixture.tsx", "fixture.tsx", dynamic, engine);
      return { imports: [...imports].sort(), dynamic: [...dynamic].sort() };
    };
    expect(run("oxc")).toEqual(run("babel"));
  });
}
