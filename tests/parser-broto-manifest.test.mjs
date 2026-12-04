import { test } from "vitest";
import assert from "node:assert/strict";
import { parseBrotoManifest } from "../build/broto-manifest.mjs";
import { parseSource, clearSourceParserCache } from "../build/source-parser.mjs";

test("caches unchanged source as frozen AST, isolates sourceType, and supports non-strict JS", () => {
  clearSourceParserCache();
  const first = parseSource("demo.ts", "const x: number = 1;");
  assert.equal(parseSource("demo.ts", "const x: number = 1;"), first);
  assert.notEqual(parseSource("demo.ts", "const x: number = 2;"), first);
  assert.notEqual(parseSource("demo.ts", "const x: number = 1;", { sourceType: "module" }), first);
  assert.equal(Object.isFrozen(first.program), true);
  assert.throws(() => {
    first.program.body = [];
  }, TypeError);
  const sloppy = parseSource("legacy.js", "with (obj) { a = 1; }");
  assert.equal(sloppy.program.type, "Program");
});

const prefix =
  'import { defineScript as script } from "@/runtime/broto/capabilities/manifest.js"; import { http as network } from "@/runtime/broto/capabilities/http.js";';

test("extracts aliased factories and parenthesized default exports without executing setup", () => {
  const result = parseBrotoManifest(
    prefix +
      'export default (script({ id: "demo", matches: ["https://example.com/*"], capabilities: { http: network({ connect: ["example.com"] }) }, setup() { throw new Error("never execute"); } }));',
  );
  assert.deepEqual(result.capabilities, [
    {
      key: "http",
      source: "@/runtime/broto/capabilities/http.js",
      name: "http",
      options: [{ connect: ["example.com"] }],
    },
  ]);
});

test("resolves relative capability imports from relative and absolute userscript paths", () => {
  const source =
    'import { defineScript } from "../../runtime/broto/capabilities/manifest.js"; import { storage } from "../../runtime/broto/capabilities/storage.js"; export default defineScript({ id: "demo", matches: ["https://example.com/*"], capabilities: { storage: storage() }, setup() {} });';
  const result = parseBrotoManifest(source, "src/userscripts/demo/index.tsx");
  assert.equal(result.id, "demo");
  assert.equal(result.capabilities[0].name, "storage");

  const absResult = parseBrotoManifest(source, "/repo/src/userscripts/demo/index.tsx", { root: "/repo" });
  assert.equal(absResult.id, "demo");
  assert.equal(absResult.capabilities[0].name, "storage");
});

test("rejects computed capabilities, dynamic metadata, sparse arrays, missing fields, __proto__, invalid matches, and untrusted sources", () => {
  const invalidCases = [
    prefix +
      'export default script({ id: getId(), matches: ["https://example.com/*"], capabilities: {}, setup() {} });',
    prefix +
      'export default script({ id: "demo", matches: ["https://example.com/*"], capabilities: { ...all }, setup() {} });',
    prefix + 'export default script({ id: "demo", matches: ["https://example.com/*"], setup() {} });',
    prefix +
      'export default script({ id: "demo", matches: ["https://example.com/*", ,], capabilities: {}, setup() {} });',
    prefix + 'export default script({ id: "demo", matches: ["*"], capabilities: {}, setup() {} });',
    prefix + 'export default script({ id: "demo", matches: [""], capabilities: {}, setup() {} });',
    prefix +
      'export default script({ id: "demo", matches: ["https://example.com/*"], capabilities: { ["__proto__"]: network() }, setup() {} });',
    prefix +
      'export default script({ id: "demo", matches: ["https://example.com/*"], capabilities: { "__proto__": network() }, setup() {} });',
    'import { defineScript } from "./evil.js"; export default defineScript({ id: "demo", matches: ["https://example.com/*"], capabilities: {}, setup() {} });',
    'import { defineScript } from "@/runtime/broto/capabilities/manifest.js"; import { evil } from "./evil.js"; export default defineScript({ id: "demo", matches: ["https://example.com/*"], capabilities: { evil: evil() }, setup() {} });',
  ];
  for (const source of invalidCases) {
    assert.throws(() => parseBrotoManifest(source), /BROTO E120.*at offset \d+/);
  }
});
