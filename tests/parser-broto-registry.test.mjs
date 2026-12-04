import { expect, it } from "vitest";
import { resolveManifestCapabilities } from "../build/broto-registry.mjs";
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
