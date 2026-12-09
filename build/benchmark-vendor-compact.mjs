import { spawnSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { gzipSync, brotliCompressSync } from "node:zlib";
import { performance } from "node:perf_hooks";

async function measure(enabled, joinLines = false) {
  const started = performance.now();
  const result = spawnSync(process.execPath, ["build/build.mjs"], {
    env: {
      ...process.env,
      ROD_VENDOR_COMPACT: enabled ? "1" : "0",
      ROD_VENDOR_ATTRIBUTION: "0",
      ROD_VENDOR_JOIN_LINES: joinLines ? "1" : "0",
    },
    stdio: "inherit",
  });

  if (result.error) throw result.error;

  if (result.status !== 0)
    throw new Error("Benchmark build failed: " + result.status);

  const durationMs = Math.round(performance.now() - started);
  const files = {};

  for (const name of (await readdir("dist"))
    .filter((name) => name.endsWith(".user.js"))
    .sort()) {
    const bytes = await readFile("dist/" + name);

    files[name] = {
      bytes: bytes.length,
      gzip: gzipSync(bytes).length,
      brotli: brotliCompressSync(bytes).length,
    };
  }

  if (!Object.keys(files).length)
    throw new Error("No userscript artifacts found");

  return { durationMs, files };
}

const baseline = await measure(false);
const compact = await measure(true);
const joined = await measure(true, true);
const rows = Object.entries(baseline.files).map(([name, before]) => {
  const after = compact.files[name];

  if (!after) throw new Error("Missing compact artifact: " + name);

  return {
    name,
    before: before.bytes,
    after: after.bytes,
    saved: before.bytes - after.bytes,
    gzipSaved: before.gzip - after.gzip,
    brotliSaved: before.brotli - after.brotli,
  };
});

console.table(rows);

const joinedRows = Object.entries(compact.files).map(([name, before]) => {
  const after = joined.files[name];

  if (!after) throw new Error("Missing joined artifact: " + name);

  return {
    name,
    saved: before.bytes - after.bytes,
    gzipSaved: before.gzip - after.gzip,
    brotliSaved: before.brotli - after.brotli,
  };
});

console.table(joinedRows);
console.info(
  "VENDOR_BENCHMARK",
  JSON.stringify({ baseline, compact, joined, rows, joinedRows }),
);
