import { expect, it } from "vitest";
import { resolveManifestCapabilities } from "../build/broto-registry.mjs";
import { brotoRegistry } from "../build/broto-default-registry.mjs";
import { compileBrotoScript } from "../build/broto-compile.mjs";
it("derives exact literal GM connect permissions and rejects wildcards", () => {
  const source = connect => `import {defineScript} from "@/runtime/broto/capabilities/manifest"; import {gmHttp} from "@/runtime/broto/capabilities/gm-http"; export default defineScript({id:"pilot",matches:["https://example.com/*"],capabilities:{net:gmHttp({connect:${JSON.stringify(connect)}})},setup(){}})`;
  const manifest = compileBrotoScript(source(["api.example.com", "a.example.com", "api.example.com"]), "pilot.ts", brotoRegistry);
  expect(manifest.connects).toEqual(["a.example.com", "api.example.com"]);
  expect(manifest.grants).toEqual(["GM.xmlHttpRequest", "GM_xmlhttpRequest"]);
  expect(() => compileBrotoScript(source(["*"]), "pilot.ts", brotoRegistry)).toThrow("E134");
});
it("permits only explicitly pinned side-effect requires", () => {
  const source = requires => `import {defineScript} from "@/runtime/broto/capabilities/manifest"; export default defineScript({id:"pilot",matches:["https://example.com/*"],requires:${JSON.stringify(requires)},capabilities:{},setup(){}})`;
  const url = "https://raw.githubusercontent.com/owner/repo/" + "a".repeat(40) + "/library.js";
  expect(compileBrotoScript(source([url]), "pilot.ts", brotoRegistry).requires).toEqual([url]);
  expect(() => compileBrotoScript(source(["https://raw.githubusercontent.com/owner/repo/main/lib.js"]), "pilot.ts", brotoRegistry)).toThrow("E120");
});
const base = { id: "base", source: "./base", name: "base", grants: ["GM_getValue"] };
const http = { id: "http", source: "./http", name: "http", dependencies: ["base"], grants: ["GM_xmlhttpRequest"], connects: ["example.com"] };
const manifest = { capabilities: [{ key: "request", source: "./http", name: "http", options: [] }] };
it("resolves only declared closure and permissions", () => {
  expect(resolveManifestCapabilities(manifest, [base, http, { id: "unused", grants: ["GM_setValue"] }])).toEqual({
    direct: [{ key: "request", id: "http", options: [] }],
    resolved: ["base", "http"], grants: ["GM_getValue", "GM_xmlhttpRequest"], connects: ["example.com"],
  });
});
it("rejects unknown factories, cycles and unsupported options", () => {
  expect(() => resolveManifestCapabilities(manifest, [base])).toThrow("E133");
  expect(() => resolveManifestCapabilities(manifest, [http, { ...base, dependencies: ["http"] }])).toThrow("E130");
  expect(() => resolveManifestCapabilities({ capabilities: [{ ...manifest.capabilities[0], options: [true] }] }, [base, http])).toThrow("E134");
});
it("rejects ambiguous factories and malformed permissions", () => {
  expect(() => resolveManifestCapabilities(manifest, [base, http, { ...http, id: "other" }])).toThrow("E133");
  expect(() => resolveManifestCapabilities(manifest, [base, { ...http, connects: ["example.com\n@grant unsafeWindow"] }])).toThrow("E136");
});
