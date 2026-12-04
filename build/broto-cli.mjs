import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { buildBrotoArtifact } from "./broto-artifact.mjs";

const [entry, destination = "dist/broto"] = process.argv.slice(2);
if (!entry || process.argv.length > 4) {
  console.error("Usage: node build/broto-cli.mjs <entry.ts> [output-directory]");
  process.exitCode = 2;
} else {
  try {
    const root = process.cwd();
    const artifact = await buildBrotoArtifact(root, entry);
    if (!/^[a-z0-9][a-z0-9-]*\.user\.js$/.test(artifact.filename)) throw new Error("BROTO E161: Invalid artifact filename");
    const out = path.resolve(root, destination);
    await mkdir(out, { recursive: true });
    const { code, ...report } = artifact;
    await writeFile(path.join(out, artifact.filename), code, "utf8");
    await writeFile(path.join(out, artifact.filename.replace(/\.user\.js$/, ".manifest.json")), JSON.stringify(report, null, 2) + "\n", "utf8");
    console.info("BROTO_ARTIFACT", JSON.stringify({ filename: artifact.filename, bytes: artifact.bytes, gzip: artifact.gzip, brotli: artifact.brotli }));
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
