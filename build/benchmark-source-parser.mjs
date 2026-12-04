import { readdir, readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { performance } from "node:perf_hooks";
import { parse } from "@babel/parser";
import { parseSource, clearSourceParserCache } from "./source-parser.mjs";

async function walk(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else if (/\.[jt]sx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) files.push(path);
  }
  return files;
}
const sources = await Promise.all((await walk("src")).sort().map(async file => ({ file, source: await readFile(file, "utf8") })));
const engines = {
  babel: ({file, source}) => parse(source, { sourceType: "unambiguous", plugins: [...(/\.tsx?$/.test(file) ? ["typescript"] : []), ...(/\.[jt]sx$/.test(file) ? ["jsx"] : [])] }).program,
  oxc: ({file, source}) => parseSource(file, source).program,
};
const samples = { babel: [], oxc: [] };
const failures = { babel: new Set(), oxc: new Set() };
for (let round = 0; round < 6; round++) {
  for (const name of round % 2 ? ["oxc", "babel"] : ["babel", "oxc"]) {
    clearSourceParserCache();
    const start = performance.now();
    for (const input of sources) {
      try { engines[name](input); } catch { failures[name].add(input.file); }
    }
    if (round) samples[name].push(performance.now() - start);
  }
}
const median = values => [...values].sort((a,b) => a-b)[Math.floor(values.length/2)];
console.log(JSON.stringify({ files: sources.length, bytes: sources.reduce((n,x) => n+Buffer.byteLength(x.source),0), samples, medianMs: Object.fromEntries(Object.entries(samples).map(([k,v]) => [k,median(v)])), failures: Object.fromEntries(Object.entries(failures).map(([k,v]) => [k,[...v]])), comparable: !failures.babel.size && !failures.oxc.size }, null, 2));
if (failures.babel.size || failures.oxc.size) process.exitCode = 1;
