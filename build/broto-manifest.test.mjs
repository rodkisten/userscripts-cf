import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBrotoManifest } from "./broto-manifest.mjs";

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
