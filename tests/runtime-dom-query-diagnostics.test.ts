import { describe, expect, it } from "vitest";
import { inspectDomQueries, observeDomQuery, subscribeDomQueries, invokeDomQuery } from "../src/runtime/broto/monkey";

describe("script-local DOM diagnostics", () => {
  it("records missing and recovered without changing identity", () => {
    const result = { length: 0 };
    expect(observeDomQuery("identity", "querySelector", ".x", () => null)).toBeNull();
    expect(observeDomQuery("identity", "querySelector", ".x", () => result)).toBe(result);
    expect(inspectDomQueries().find((event) => event.scope === "identity")?.status).toBe("recovered");
  });
  it("preserves original syntax errors", () => {
    const error = new SyntaxError("invalid");
    try {
      observeDomQuery("invalid", "querySelector", "[", () => { throw error; });
      throw new Error("expected exception");
    } catch (caught) { expect(caught).toBe(error); }
    expect(inspectDomQueries().find((event) => event.scope === "invalid")?.status).toBe("invalid");
  });
  it("isolates throwing and recursive listeners", () => {
    const stop = subscribeDomQueries(() => {
      observeDomQuery("recursive", "querySelector", ".nested", () => null);
      throw new Error("listener failure");
    });
    try {
      expect(observeDomQuery("outer", "querySelector", ".x", () => null)).toBeNull();
      expect(inspectDomQueries().some((event) => event.scope === "recursive")).toBe(false);
    } finally { stop(); }
  });
  it("does not diagnose ordinary objects", () => {
    const target = { querySelector() { return null; } };
    expect(invokeDomQuery("ordinary", "querySelector", target, target.querySelector, ".x")).toBeNull();
    expect(inspectDomQueries().some((event) => event.scope === "ordinary")).toBe(false);
  });
  it("does not coerce non-string selectors", () => {
    const selector = { toString() { throw new Error("unexpected coercion"); } };
    expect(observeDomQuery("nonstring", "querySelector", selector, () => null)).toBeNull();
  });
});
