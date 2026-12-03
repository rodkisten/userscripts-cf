import { describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { materializeVersionedArtifacts } from "../build/versioned-artifacts.mjs";

describe("versioned artifacts", () => {
  it("accepts the CI publication version and rejects unsafe versions", async () => {
    const dist = await fs.mkdtemp(path.join(os.tmpdir(), "userscripts-artifacts-ci-"));
    try {
      const version = "8.0.6.47185302732.1";
      await fs.writeFile(path.join(dist, "github.user.js"), "// user");
      await fs.writeFile(path.join(dist, "github.meta.js"), "// meta");
      const script = { id: "github", version, file: "github.user.js", metaFile: "github.meta.js" };
      expect(await materializeVersionedArtifacts(dist, { scripts: [script] })).toEqual([
        `releases/github/${version}/github.meta.js`,
        `releases/github/${version}/github.user.js`,
      ]);
      for (const invalid of ["../8.0.6", "8.0.6.1", "8.0.6.1.2.3", "8.0.6/1/2"]) {
        await expect(materializeVersionedArtifacts(dist, { scripts: [{ ...script, version: invalid }] })).rejects.toThrow("Invalid manifest version");
      }
    } finally {
      await fs.rm(dist, { recursive: true, force: true });
    }
  });

  it("creates immutable per-script and metadata URLs", async () => {
    const dist = await fs.mkdtemp(path.join(os.tmpdir(), "userscripts-artifacts-"));
    await fs.writeFile(path.join(dist, "alpha.user.js"), "// user\n");
    await fs.writeFile(path.join(dist, "alpha.meta.js"), "// meta\n");
    const created = await materializeVersionedArtifacts(dist, {
      scripts: [
        { id: "alpha", version: "1.2.3", file: "alpha.user.js", metaFile: "alpha.meta.js" },
        { id: "standalone", version: "8.0.0", file: "standalone.user.js", metaFile: "standalone.meta.js" },
      ],
    });
    expect(created).toEqual(["releases/alpha/1.2.3/alpha.meta.js", "releases/alpha/1.2.3/alpha.user.js"]);
    await expect(fs.readFile(path.join(dist, created[1]), "utf8")).resolves.toBe("// user\n");
    await fs.rm(dist, { recursive: true, force: true });
  });
});
