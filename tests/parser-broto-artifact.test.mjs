import { expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { renderBrotoMetadata, buildBrotoArtifact } from "../build/broto-artifact.mjs";
it("inlines CSS into one userscript with no external stylesheet asset", async () => {
  const artifact = await buildBrotoArtifact(process.cwd(), "tests/fixtures/broto/style-pilot.ts");
  expect(artifact.filename).toBe("style-pilot.user.js");
  expect(artifact.code).toMatch(/color:\s*(?:#123|#112233|rgb\(17,\s*34,\s*51\))/);
  expect(artifact.manifest.grants).toEqual([]);
}, 60000);
it("builds the X2 capability candidate without legacy core or other userscripts", async () => {
  const artifact = await buildBrotoArtifact(process.cwd(), "src/userscripts/x2/capability-entry.ts", {
    forbidden: [/src\/core\/runtime(?:-react)?\.(?:ts|tsx)$/, /src\/userscripts\/(?!x2\/)/],
  });
  expect(artifact.filename).toBe("x2.user.js");
  expect(artifact.manifest.connects).toEqual(["abs.twimg.com", "twitter.com", "x.com"]);
  expect(artifact.manifest.resolved).toContain("query");
  expect(artifact.manifest.resolved).toContain("dock-host");
  console.info("BROTO_X2_ARTIFACT", JSON.stringify({ bytes: artifact.bytes, gzip: artifact.gzip, brotli: artifact.brotli, modules: artifact.modules.length }));
}, 120000);
it("builds the experimental Inspektor candidate with explicit host and no legacy core runtime", async () => {
  const artifact = await buildBrotoArtifact(process.cwd(), "src/userscripts/inspektor/capability-entry.ts", {
    forbidden: [/src\/core\/runtime(?:-react)?\.(?:ts|tsx)$/, /src\/userscripts\/(?!inspektor\/)/],
  });
  expect(artifact.filename).toBe("inspektor.user.js");
  expect(artifact.manifest.resolved).toEqual(["react-ui", "dock-host", "dock-client", "styles", "scope"]);
  expect(artifact.code).toContain("// @run-at document-start");
  expect(artifact.code).toContain("// @exclude https://rod.migos.club/userscripts/inspector*");
  expect(artifact.modules.some(module => /capabilities\/dock-host/.test(module.id))).toBe(true);
  console.info("BROTO_INSPEKTOR_ARTIFACT", JSON.stringify({ bytes: artifact.bytes, gzip: artifact.gzip, brotli: artifact.brotli, modules: artifact.modules.length }));
}, 120000);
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
  expect(artifact.manifest.grants).toEqual([]);
  expect(artifact.modules.some(module => /capabilities\/(http|storage)\./.test(module.id))).toBe(false);
  console.info("BROTO_ARTIFACT", JSON.stringify({ bytes: artifact.bytes, gzip: artifact.gzip, brotli: artifact.brotli }));
}, 60000);
it("executes the CLI and emits exactly the selected I/O permissions and modules", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "broto-artifact-"));
  try {
    await promisify(execFile)(process.execPath, ["build/broto-cli.mjs", "tests/fixtures/broto/io-pilot.ts", directory]);
    const code = await readFile(path.join(directory, "io-pilot.user.js"), "utf8");
    const report = JSON.parse(await readFile(path.join(directory, "io-pilot.manifest.json"), "utf8"));
    expect(report.manifest.grants).toEqual(["GM.deleteValue", "GM.getValue", "GM.setValue", "GM_deleteValue", "GM_getValue", "GM_setValue"].sort());
    expect(report.manifest.connects).toEqual([]);
    expect(code).not.toContain("// @grant none");
    expect(code).not.toContain("// @connect ");
    for (const grant of report.manifest.grants) expect(code).toContain("// @grant " + grant + "\n");
    expect(report.bytes).toBe(Buffer.byteLength(code));
    expect(report.modules.some(module => /capabilities\/http\./.test(module.id))).toBe(true);
    expect(report.modules.some(module => /capabilities\/storage\./.test(module.id))).toBe(true);
    expect(report.modules.some(module => /capabilities\/dom\.|node_modules|rod-dock|src\/core\/runtime/.test(module.id))).toBe(false);
    expect(report.bytes).toBeLessThan(30000);
    console.info("BROTO_IO_ARTIFACT", JSON.stringify({ bytes: report.bytes, gzip: report.gzip, brotli: report.brotli, modules: report.modules.length }));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 60000);
