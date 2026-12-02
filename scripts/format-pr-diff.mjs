import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as prettier from "prettier";

export function ranges(patch, side = "new") {
  return [...patch.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map((m) => {
    const index = side === "new" ? 3 : 1;
    return { start: Number(m[index]), count: Number(m[index + 1] ?? 1) };
  });
}

export function withinDiff(changes, allowed) {
  return changes.every(({ start, count }) => allowed.some((range) =>
    count > 0
      ? start >= range.start && start + count <= range.start + range.count
      : start >= range.start && start < range.start + range.count
  ));
}

function compare(before, after) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-format-"));
  try {
    const a = path.join(dir, "before");
    const b = path.join(dir, "after");
    fs.writeFileSync(a, before);
    fs.writeFileSync(b, after);
    const result = spawnSync("git", ["diff", "--no-index", "--no-ext-diff", "--unified=0", "--", a, b], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    if (result.status !== 0 && result.status !== 1) throw new Error(result.stderr || "Cannot compare formatting diff");
    return ranges(result.stdout, "old");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function formatPrDiff(files, baseSha, headSha) {
  for (const file of files) {
    const patch = execFileSync("git", ["diff", "--no-ext-diff", "--unified=0", baseSha + "..." + headSha, "--", file], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    const allowed = ranges(patch).filter((range) => range.count > 0);
    if (!allowed.length) continue;
    const info = await prettier.getFileInfo(file, { ignorePath: ".prettierignore" });
    if (info.ignored || !info.inferredParser) continue;
    const original = fs.readFileSync(file, "utf8");
    const config = await prettier.resolveConfig(file);
    const options = { ...config, filepath: file };
    const offsets = [0];
    for (let i = 0; i < original.length; i++) if (original[i] === "\n") offsets.push(i + 1);
    let current = original;
    for (const range of [...allowed].reverse()) {
      const candidate = await prettier.format(current, {
        ...options,
        rangeStart: offsets[range.start - 1] ?? current.length,
        rangeEnd: offsets[range.start + range.count - 1] ?? current.length,
      });
      if (withinDiff(compare(original, candidate), allowed)) current = candidate;
      else console.log("Skipping formatting that expands outside PR diff:", file, range.start);
    }
    if (current !== original) fs.writeFileSync(file, current);
  }
}
