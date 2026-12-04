import { test } from "vitest";
import assert from "node:assert/strict";
import { parseBrotoManifest } from "../build/broto-manifest.mjs";
import { parseSource, clearSourceParserCache } from "../build/source-parser.mjs";

test("caches unchanged source and invalidates changed content", () => {
  clearSourceParserCache();
  const first = parseSource("demo.ts", "const x: number = 1;");
  assert.equal(parseSource("demo.ts", "const x: number = 1;"), first);
  assert.notEqual(parseSource("demo.ts", "const x: number = 2;"), first);
});

const prefix = 'import { defineScript as script } from "./manifest.js"; import { http as network } from "./http.js";';
test("extracts aliased factories without executing setup", () => {
  const result = parseBrotoManifest(prefix + 'export default script({ id: "demo", matches: ["https://example.com/*"], capabilities: { http: network({ connect: ["example.com"] }) }, setup() { throw new Error("never execute"); } });');
  assert.deepEqual(result.capabilities, [{ key: "http", source: "./http.js", name: "http", options: [{ connect: ["example.com"] }] }]);
});
test("rejects computed capabilities and dynamic metadata", () => {
  for (const body of ['id: getId(), matches: ["*"], capabilities: {}, setup() {}', 'id: "demo", matches: ["*"], capabilities: { ...all }, setup() {}']) {
    assert.throws(() => parseBrotoManifest(prefix + "export default script({" + body + "});"), /BROTO E120/);
  }
});
