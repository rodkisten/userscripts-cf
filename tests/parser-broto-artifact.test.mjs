import { expect, it } from "vitest";
import { renderBrotoMetadata, buildBrotoArtifact } from "../build/broto-artifact.mjs";
const manifest = { id: "pilot", matches: ["https://example.com/*"], grants: [], connects: [] };
it("renders deterministic metadata and denies newline injection", () => {
  expect(renderBrotoMetadata(manifest)).toContain("// @grant none");
  expect(renderBrotoMetadata({ ...manifest, grants: ["GM_xmlhttpRequest"], connects: ["example.com"] })).toContain("// @connect example.com");
  expect(() => renderBrotoMetadata({ ...manifest, name: "bad\n// @grant unsafeWindow" })).toThrow("E160");
});
it("builds an installable artifact with actual emitted footprint", async () => {
  const artifact = await buildBrotoArtifact(process.cwd(), "tests/fixtures/broto/pilot.ts", { forbidden: [/node_modules/, /src\/core\/runtime/, /rod-dock/] });
  expect(artifact.filename).toBe("dom-pilot.user.js");
  expect(artifact.code.startsWith("// ==UserScript==")).toBe(true);
  expect(artifact.bytes).toBeLessThan(30000);
  console.info("BROTO_ARTIFACT", JSON.stringify({ bytes: artifact.bytes, gzip: artifact.gzip, brotli: artifact.brotli }));
}, 60000);
