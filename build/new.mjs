import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { matchURL } from "../src/core/match.ts";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2).filter((arg) => arg !== "--");
if (args[0] === "create") args.shift();
const [id, url] = args;
if (!/^[a-z][a-z0-9-]*$/.test(id || "") || !url || args.length !== 2)
  throw Error("Use: pnpm broto create meu-script https://site.com/*");
matchURL(url, "https://example.com/");
const directory = path.join(root, "src/userscripts", id);
const registryPath = path.join(root, "userscripts.versions.json");
const registry = JSON.parse(await fs.readFile(registryPath, "utf8"));
if (Object.hasOwn(registry.scripts, id) || Object.hasOwn(registry.disabledScripts ?? {}, id))
  throw Error("Userscript ID already registered: " + id);
await fs.mkdir(directory);
try {
  await fs.writeFile(
    path.join(directory, "index.tsx"),
    `import { defineScript } from "@/runtime/broto/sdk.js";

export default defineScript({
  id: ${JSON.stringify(id)},
  metadata: { name: ${JSON.stringify(id)}, matches: [${JSON.stringify(url)}], unified: false },
  setup({ ui }) {
    ui.mount(<button type="button">Hello Broto!</button>);
  },
});
`,
    { flag: "wx" },
  );
  registry.scripts[id] = { version: "0.1.0" };
  await fs.writeFile(registryPath, JSON.stringify(registry, null, 2) + "\n");
} catch (error) {
  await fs.rm(directory, { recursive: true, force: true });
  throw error;
}
console.log("Created src/userscripts/" + id + "/index.tsx and registered version 0.1.0");
