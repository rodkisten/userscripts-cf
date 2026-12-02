import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { readSDKManifest } from "./sdk-manifest.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const userscriptsRoot = path.join(root, "src/userscripts");
const entryExtensions = [".tsx", ".ts", ".jsx", ".js"];

async function resolveEntry(directory, folder, configuredEntry) {
  if (configuredEntry) return configuredEntry;
  for (const extension of entryExtensions) {
    const absolute = path.join(directory, "index" + extension);
    try {
      if ((await fs.stat(absolute)).isFile()) return `src/userscripts/${folder}/index${extension}`;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  throw new Error(`Userscript ${folder} needs an index.ts, index.tsx, index.js or index.jsx entry`);
}

export async function discoverUserscripts() {
  const directories = (await fs.readdir(userscriptsRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .sort((left, right) => left.name.localeCompare(right.name));
  const manifests = [];

  for (const directory of directories) {
    const manifestPath = path.join(userscriptsRoot, directory.name, "manifest.js");
    try {
      await fs.access(manifestPath);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      let entry;
      try {
        entry = await resolveEntry(path.join(userscriptsRoot, directory.name), directory.name);
      } catch (entryError) {
        if (entryError.message.includes("needs an index")) continue;
        throw entryError;
      }
      const manifest = readSDKManifest(await fs.readFile(path.join(root, entry), "utf8"), directory.name);
      if (manifest) manifests.push(Object.freeze({ ...manifest, entry }));
      continue;
    }

    // !!! LEGACY COMPATIBILITY: REMOVE MANIFEST.JS DISCOVERY ONLY AFTER ALL USERSCRIPTS MIGRATE TO STATIC SDK METADATA !!!
    const module = await import(pathToFileURL(manifestPath).href);
    const manifest = module.default;
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
      throw new Error(`Invalid userscript manifest: ${directory.name}/manifest.js`);
    }

    const id = manifest.id || directory.name;
    manifests.push(
      Object.freeze({
        ...manifest,
        id,
        entry: await resolveEntry(path.join(userscriptsRoot, directory.name), directory.name, manifest.entry),
      }),
    );
  }

  return manifests;
}

export const allUserscripts = Object.freeze(await discoverUserscripts());
export default Object.freeze(allUserscripts.filter((script) => script.enabled !== false));
