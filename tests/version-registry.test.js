import { describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { bundleInventory, loadVersionRegistry, publicationVersion, versionForTarget } from "../build/version-registry.mjs";

describe("userscript version registry", () => {
  it("validates configured IDs and resolves individual target versions", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "userscripts-version-registry-"));
    await fs.writeFile(
      path.join(root, "userscripts.versions.json"),
      JSON.stringify({ schemaVersion: 1, scripts: { alpha: { version: "1.2.3" } } }),
    );

    const registry = await loadVersionRegistry(root, [{ id: "alpha" }]);
    expect(versionForTarget("alpha", "8.0.0", registry)).toBe(publicationVersion("1.2.3"));
    expect(versionForTarget("standalone", "8.0.0", registry)).toBe(publicationVersion("8.0.0"));
    await fs.rm(root, { recursive: true, force: true });
  });

  it("preserves disabled script versions outside the active build registry", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "userscripts-version-registry-"));
    await fs.writeFile(
      path.join(root, "userscripts.versions.json"),
      JSON.stringify({
        schemaVersion: 1,
        scripts: { active: { version: "1.2.3" } },
        disabledScripts: { disabled: { version: "0.4.0" } },
      }),
    );

    const registry = await loadVersionRegistry(root, [{ id: "active" }]);

    expect(registry.disabledScripts.disabled.version).toBe("0.4.0");
    await fs.rm(root, { recursive: true, force: true });
  });

  it("rejects registry records without a matching configured script", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "userscripts-version-registry-"));
    await fs.writeFile(
      path.join(root, "userscripts.versions.json"),
      JSON.stringify({
        schemaVersion: 1,
        scripts: { active: { version: "1.2.3" }, stale: { version: "0.4.0" } },
      }),
    );

    await expect(loadVersionRegistry(root, [{ id: "active" }])).rejects.toThrow(/unknown: stale/);
    await fs.rm(root, { recursive: true, force: true });
  });

  it("writes standalone inventory after the userscript manifest", () => {
    const inventory = bundleInventory(
      { id: "standalone", definitions: [{ id: "alpha" }, { id: "beta" }] },
      { scripts: { alpha: { version: "1.2.3" }, beta: { version: "4.5.6" } } },
      "abcdef123456",
    );

    expect(inventory).toContain("// ==RodBundle==");
    expect(inventory).toContain("// @rod-includes alpha@1.2.3");
    expect(inventory).toContain("// @rod-includes beta@4.5.6");
    expect(inventory).toContain("// ==/RodBundle==");
  });
});
