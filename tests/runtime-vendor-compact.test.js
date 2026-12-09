import { describe, expect, it } from "vitest";
import { runInNewContext } from "node:vm";
import { compactVendorWhitespace } from "../build/vendor-compact.mjs";

describe("vendor whitespace compaction", () => {
  it("preserves local statements and execution results", () => {
    const code = "const  vendor  =  42;\nconst  local  =  vendor + 1;\nlocal;";
    const map = {
      sources: ["node_modules/pkg/index.js", "src/local.ts"],
      mappings: "AAAA;ACAA;AAAA",
    };
    const result = compactVendorWhitespace(code, map);

    expect(result.code).toBe(
      "const vendor = 42;\nconst  local  =  vendor + 1;\nlocal;",
    );
    expect(runInNewContext(result.code)).toBe(runInNewContext(code));
    expect(result.savedBytes).toBe(3);
  });
  it("preserves unmapped and mixed statements", () => {
    const code = "const  x  =  1;";

    expect(compactVendorWhitespace(code, null).code).toBe(code);
    expect(
      compactVendorWhitespace(code, {
        sources: ["node_modules/pkg/index.js", "src/local.ts"],
        mappings: "AAAA,MCAA",
      }).code,
    ).toBe(code);
  });
  it("preserves literal contents and license comments", () => {
    const code = 'const  x  =  /* @license  MIT */ "a  b";\nx;';
    const result = compactVendorWhitespace(code, {
      sources: ["node_modules/pkg/index.js"],
      mappings: "AAAA;AAAA",
    });

    expect(result.code).toContain('/* @license  MIT */ "a  b"');
    expect(runInNewContext(result.code)).toBe("a  b");
  });
  it("compacts delimiters without changing regex or template literals", () => {
    const code =
      "const f = (a, b) => [a, b];\nconst r = /a  b/;\nconst t = `a  b`;\nJSON.stringify([f(1, 2), r.source, t]);";
    const result = compactVendorWhitespace(code, {
      sources: ["node_modules/pkg/index.js"],
      mappings: "AAAA;AAAA;AAAA;AAAA",
    });

    expect(result.savedBytes).toBeGreaterThan(0);
    expect(result.code).toContain("/a  b/");
    expect(result.code).toContain("`a  b`");
    expect(runInNewContext(result.code)).toBe(runInNewContext(code));
  });
  it("removes vendor indentation while preserving line breaks", () => {
    const code = "function f() {\n    return 42;\n}\nf();";
    const result = compactVendorWhitespace(code, {
      sources: ["node_modules/pkg/index.js"],
      mappings: "AAAA;AAAA;AAAA;AAAA",
    });

    expect(result.code).not.toContain("    return");
    expect(result.code.split("\n")).toHaveLength(code.split("\n").length);
    expect(runInNewContext(result.code)).toBe(42);
  });
});
