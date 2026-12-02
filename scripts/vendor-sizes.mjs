import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { gzipSync, brotliCompressSync } from "node:zlib";

const root = path.resolve(process.argv[2] || "dist");
const files = (await fs.readdir(root)).filter((file) => file.endsWith(".user.js")).sort();
if (!files.length) throw new Error("No userscripts found in " + root);
const size = (buffer) => ({
  raw: buffer.length,
  gzip: gzipSync(buffer).length,
  brotli: brotliCompressSync(buffer).length,
});
const mb = (n) => (n / 1e6).toFixed(3);
const rows = [];
const unique = new Map();
const overlaps = [];
const baseline = { standalone: 9627699 }; // Previously measured local archive, raw bytes.
for (const file of files) {
  const id = file.slice(0, -8);
  const main = size(await fs.readFile(path.join(root, file)));
  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(path.join(root, "vendor", id + ".manifest.json"), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const vendors = { raw: 0, gzip: 0, brotli: 0 };
  const modules = new Map();
  for (const artifact of manifest?.vendors || []) {
    if (!unique.has(artifact.file)) {
      const buffer = await fs.readFile(path.join(root, "vendor", artifact.file));
      if (createHash("sha256").update(buffer).digest("hex") !== artifact.sha256)
        throw new Error("Vendor integrity mismatch: " + artifact.file);
      unique.set(artifact.file, size(buffer));
    }
    for (const moduleId of Object.keys(artifact.graph || {})) {
      if (!moduleId.includes("node_modules/")) continue;
      const owners = modules.get(moduleId) || new Set();
      owners.add(artifact.id);
      modules.set(moduleId, owners);
    }
    const measured = unique.get(artifact.file);
    for (const key of Object.keys(vendors)) vendors[key] += measured[key];
  }
  for (const [moduleId, owners] of modules)
    if (owners.size > 1) overlaps.push({ target: id, module: moduleId, vendors: [...owners].join(", ") });
  rows.push({
    target: id,
    "main MB": mb(main.raw),
    "vendor MB": mb(vendors.raw),
    "total MB": mb(main.raw + vendors.raw),
    "gzip MB": mb(main.gzip + vendors.gzip),
    "brotli MB": mb(main.brotli + vendors.brotli),
    "main savings": baseline[id] ? ((1 - main.raw / baseline[id]) * 100).toFixed(2) + "%" : "n/a",
    "total savings": baseline[id]
      ? ((1 - (main.raw + vendors.raw) / baseline[id]) * 100).toFixed(2) + "%"
      : "n/a",
    budget: main.raw < 6000000 ? "PASS" : "OVER",
  });
}
console.table(rows);
console.table(
  [...unique].map(([file, s]) => ({
    vendor: file,
    "raw MB": mb(s.raw),
    "gzip MB": mb(s.gzip),
    "brotli MB": mb(s.brotli),
  })),
);
if (overlaps.length) console.table(overlaps);
console.log("Resolved module overlap candidates:", overlaps.length);
console.log("Budget: main userscript only; totals include generated vendors, not third-party @require URLs.");
