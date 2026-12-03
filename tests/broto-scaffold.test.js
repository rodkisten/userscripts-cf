import { describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createUserscript } from "../build/new.mjs";
import { readSDKManifest } from "../build/sdk-manifest.mjs";

describe("Broto scaffold", () => {
  it("creates a headless multi-site entry and preserves existing versions", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "broto-scaffold-"));
    try {
      await fs.mkdir(path.join(root, "src/userscripts"), { recursive: true });
      const registry = path.join(root, "userscripts.versions.json");
      await fs.writeFile(
        registry,
        JSON.stringify({ schemaVersion: 1, scripts: { existing: { version: "2.0.0" } } }),
      );
      const result = await createUserscript(root, [
        "create",
        "demo",
        "https://x.com/*",
        "https://twitter.com/*",
        "--headless",
      ]);
      expect(result.entry).toBe("index.ts");
      const source = await fs.readFile(path.join(root, "src/userscripts/demo/index.ts"), "utf8");
      expect(readSDKManifest(source, "demo").matches).toEqual(["https://x.com/*", "https://twitter.com/*"]);
      expect(JSON.parse(await fs.readFile(registry, "utf8")).scripts).toEqual({
        existing: { version: "2.0.0" },
        demo: { version: "0.1.0" },
      });
      await expect(createUserscript(root, ["demo", "https://x.com/*"])).rejects.toThrow("already registered");
      await expect(createUserscript(root, ["bad", "invalid"])).rejects.toThrow("Invalid match pattern");
      expect(await fs.readdir(path.join(root, "src/userscripts"))).toEqual(["demo"]);
      expect(await fs.readdir(root)).toEqual(["src", "userscripts.versions.json"]);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
