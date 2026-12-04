import path from "node:path";
import { readFile } from "node:fs/promises";
import { gzipSync, brotliCompressSync } from "node:zlib";
import { compileBrotoScript } from "./broto-compile.mjs";
import { bundleBrotoScript } from "./broto-bundle.mjs";
import { brotoRegistry } from "./broto-default-registry.mjs";

export function renderBrotoMetadata(manifest) {
  const lines = ["// ==UserScript=="];
  function field(key, value) {
    if (typeof value !== "string" || !value || /[\r\n\u2028\u2029]/.test(value)) throw new Error("BROTO E160: Invalid metadata " + key);
    lines.push("// @" + key + " " + value);
  }
  field("name", manifest.name ?? manifest.id);
  field("namespace", manifest.namespace ?? "userscripts-cf/broto");
  field("version", manifest.version ?? "0.0.0");
  for (const match of manifest.matches) field("match", match);
  for (const exclude of manifest.exclude ?? []) field("exclude", exclude);
  if (manifest.runAt) field("run-at", manifest.runAt);
  for (const require of manifest.requires ?? []) field("require", require);
  for (const grant of manifest.grants.length ? manifest.grants : ["none"]) field("grant", grant);
  for (const connect of manifest.connects) field("connect", connect);
  lines.push("// ==/UserScript==");
  return lines.join("\n");
}

export async function buildBrotoArtifact(root, entry, { registry = brotoRegistry, forbidden = [] } = {}) {
  const filename = path.resolve(root, entry);
  const manifest = compileBrotoScript(await readFile(filename, "utf8"), filename, registry, { root });
  const bundle = await bundleBrotoScript(root, entry, { forbidden });
  const code = renderBrotoMetadata(manifest) + "\n\n" + bundle.code;
  return { filename: manifest.id + ".user.js", code, manifest, modules: bundle.modules,
    bytes: Buffer.byteLength(code), gzip: gzipSync(code).length, brotli: brotliCompressSync(code).length };
}
