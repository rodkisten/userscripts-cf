import { describe, expect, it } from "vitest";
import { createVersionPlan } from "../build/version-plan.mjs";

const definitions = [{ id: "a" }, { id: "b" }];
const registry = { scripts: { a: { version: "1.2.3" }, b: { version: "4.5.6" } } };
const graphs = {
  a: { files: ["src/a.js", "src/shared.js"] },
  b: { files: ["src/b.js", "src/shared.js"] },
};
const plan = (changedFiles, bumps = {}) =>
  createVersionPlan({ definitions, registry, graphs, changedFiles, bumps });

describe("release bundle impact", () => {
  it("requires major for shared runtime changes even with a patch override", () => {
    const result = plan(["src/shared.js"], { all: "patch" });
    expect(result.affected).toEqual(["a", "b"]);
    expect(result.scripts.a).toMatchObject({ bump: "major", next: "2.0.0" });
    expect(result.scripts.b).toMatchObject({ bump: "major", next: "5.0.0" });
  });

  it.each(["pnpm-lock.yaml", "package.json", "userscripts.config.js", "distribution.config.js", "vite.config.js", "build/build.mjs", "build/bundle-runtime.mjs", "build/css-modules.mjs"])(
    "requires major for global input %s",
    (file) => {
      expect(Object.values(plan([file]).scripts).map(({ bump }) => bump)).toEqual(["major", "major"]);
    },
  );

  it("preserves isolated patch releases", () => {
    const result = plan(["src/a.js"]);
    expect(result.affected).toEqual(["a"]);
    expect(result.scripts.a.next).toBe("1.2.4");
    expect(result.scripts.b.bump).toBeNull();
  });

  it("ignores documentation and workflow changes", () => {
    expect(plan(["docs/readme.md", ".github/workflows/release.yml"]).affected).toEqual([]);
  });

  it("requires major when independent changes collectively affect every bundle", () => {
    expect(Object.values(plan(["src/a.js", "src/b.js"]).scripts).map(({ bump }) => bump)).toEqual(["major", "major"]);
  });
});
