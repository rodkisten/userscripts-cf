import { describe, expect, it } from "vitest";
import { createVendorPlan, groupVendorImports } from "../build/vendor.mjs";

describe("RodVendor discovery", () => {
  it("collects eligible imports once, including parser subpaths", () => {
    const plan = createVendorPlan();
    expect(plan.external("prettier/standalone")).toBe(true);
    expect(plan.external("prettier/plugins/typescript")).toBe(true);
    expect(plan.external("prettier/standalone")).toBe(true);
    expect([...plan.imports]).toEqual(["prettier/standalone", "prettier/plugins/typescript"]);
  });
  it("keeps local and identity-sensitive dependencies internal", () => {
    const plan = createVendorPlan();
    for (const id of ["./local.ts", "@/runtime", "react", "@codemirror/state", "prettier/unknown"]) {
      expect(plan.external(id)).toBe(false);
    }
    expect(plan.imports.size).toBe(0);
  });
  it("uses deterministic distinct global identifiers", () => {
    const a = createVendorPlan();
    const b = createVendorPlan();
    expect(a.globals("prettier/standalone")).toBe(b.globals("prettier/standalone"));
    expect(a.globals("prettier/standalone")).not.toBe(a.globals("prettier/plugins/babel"));
  });
});

describe("RodVendor editor identity", () => {
  it("groups editor imports deterministically", () => {
    expect(groupVendorImports(["@lezer/common", "@codemirror/state", "@codemirror/state"])).toEqual([
      { id: "codemirror", imports: ["@codemirror/state", "@lezer/common"] },
    ]);
  });
  it("rejects retained editor modules only when externalized", () => {
    const plan = createVendorPlan({ editor: true });
    expect(plan.external("@codemirror/state")).toBe(true);
    expect(() => plan.assertNoEditorOverlap(["/repo/node_modules/@codemirror/state/dist/index.js"])).toThrow("identity overlap");
    expect(() => plan.assertNoEditorOverlap(["/repo/src/editor.ts"])).not.toThrow();
  });
});
