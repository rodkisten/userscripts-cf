import fs from "node:fs/promises";
import path from "node:path";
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
  for (const artifact of manifest?.vendors || []) {
    if (!unique.has(artifact.file))
      unique.set(artifact.file, size(await fs.readFile(path.join(root, "vendor", artifact.file))));
    const measured = unique.get(artifact.file);
    for (const key of Object.keys(vendors)) vendors[key] += measured[key];
  }
  rows.push({
    target: id,
    "main MB": mb(main.raw),
    "vendor MB": mb(vendors.raw),
    "total MB": mb(main.raw + vendors.raw),
    "gzip MB": mb(main.gzip + vendors.gzip),
    "brotli MB": mb(main.brotli + vendors.brotli),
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
console.log("Budget: main userscript only; totals include generated vendors, not third-party @require URLs.");
