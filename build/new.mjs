import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { matchURL } from "../src/core/match.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function createUserscript(root, args) {
  const input = args.filter((arg) => arg !== "--");
  if (input[0] === "create") {
    input.shift();
  }
  const headless = input.includes("--headless");
  const [id, ...matches] = input.filter((arg) => arg !== "--headless");
  if (!/^[a-z][a-z0-9-]*$/.test(id || "") || !matches.length) {
    throw Error("Use: pnpm broto create meu-script 'https://site.com/*' [--headless]");
  }
  for (const pattern of matches) {
    matchURL(pattern, "https://example.com/");
  }
  const directory = path.join(root, "src/userscripts", id);
  const registryPath = path.join(root, "userscripts.versions.json");
  const lockPath = registryPath + ".lock";
  const temporary = registryPath + "." + randomUUID() + ".tmp";
  const lock = await fs.open(lockPath, "wx");
  let created = false;
  try {
    const registry = JSON.parse(await fs.readFile(registryPath, "utf8"));
    if (registry.schemaVersion !== 1 || !registry.scripts || Array.isArray(registry.scripts)) {
      throw Error("Invalid version registry");
    }
    if (Object.hasOwn(registry.scripts, id) || Object.hasOwn(registry.disabledScripts ?? {}, id)) {
      throw Error("Userscript ID already registered: " + id);
    }
    await fs.mkdir(directory);
    created = true;
    const entry = headless ? "index.ts" : "index.tsx";
    const setup = headless
      ? '  setup({ log }) {\n    log.info("ready");\n  },'
      : '  setup({ ui }) {\n    ui.mount(<button type="button">Hello Broto!</button>);\n  },';
    const source = [
      'import { defineScript } from "@/runtime/broto/sdk.js";',
      "",
      "export default defineScript({",
      "  id: " + JSON.stringify(id) + ",",
      "  metadata: { name: " +
        JSON.stringify(id) +
        ", matches: " +
        JSON.stringify(matches) +
        ", unified: false },",
      setup,
      "});",
      "",
    ].join("\n");
    await fs.writeFile(path.join(directory, entry), source, { flag: "wx" });
    registry.scripts[id] = { version: "0.1.0" };
    await fs.writeFile(temporary, JSON.stringify(registry, null, 2) + "\n", { flag: "wx" });
    await fs.rename(temporary, registryPath);
    return { id, entry, version: "0.1.0" };
  } catch (error) {
    if (created) {
      await fs.rm(directory, { recursive: true, force: true });
    }
    throw error;
  } finally {
    await fs.rm(temporary, { force: true });
    await lock.close();
    await fs.rm(lockPath, { force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await createUserscript(root, process.argv.slice(2));
  console.log(
    "Created src/userscripts/" + result.id + "/" + result.entry + " and registered version " + result.version,
  );
}
