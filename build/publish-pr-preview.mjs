import { AgentReporter } from "@rodkisten/uai/logger";

const log = new AgentReporter("PR preview");

import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

const published = new Map();
const digest = (body) => createHash("sha256").update(body).digest("hex");

const pr = Number(process.env.PR_NUMBER);
const token = process.env.PREVIEW_UPLOAD_TOKEN;
const origin = (process.env.PREVIEW_ORIGIN || "https://userscripts.preview.migos.club").replace(/\/$/, "");
if (!Number.isSafeInteger(pr) || pr < 1 || !token) throw Error("PR_NUMBER and PREVIEW_UPLOAD_TOKEN required");
const dir = path.resolve(process.argv[2] || path.join("dist", "pr-preview", String(pr)));
const manifest = JSON.parse(await fs.readFile(path.join(dir, "manifest.json"), "utf8"));
if (manifest.pr !== pr || !Array.isArray(manifest.scripts) || !manifest.scripts.length)
  throw Error("Invalid PR manifest");
const requiredNames = [
  "icons/pr.svg",
  ...manifest.scripts.flatMap((s) => [s.file, s.metaFile]),
  "manifest.json",
];
const optionalNames = ["design-system.html", "design-system.js", "design-system.css"];
async function upload(name, optional = false, bodyOverride) {
  if (
    !/^(?:[a-z][a-z0-9-]*\.(?:user|meta)\.js|manifest\.json|index\.html|design-system\.(?:html|js|css)|icons\/pr\.svg)$/.test(
      name,
    )
  )
    throw Error("Unsafe path " + name);
  let body = bodyOverride;
  if (body === undefined) {
    try {
      body = await fs.readFile(path.join(dir, name));
    } catch (error) {
      if (optional && error?.code === "ENOENT") {
        log.skip(name, "Optional preview asset was not generated");
        return false;
      }
      throw error;
    }
  }
  const response = await fetch(origin + "/_publish/" + pr + "/" + name, {
    method: "PUT",
    headers: { authorization: "Bearer " + token, "content-type": "application/octet-stream" },
    body,
  });
  if (!response.ok) {
    const message = await response.text();
    if (optional && response.status === 400 && message.includes("Invalid publication path")) {
      log.skip(name, "Preview worker does not support optional asset");
      return false;
    }
    throw Error("Upload " + name + ": " + response.status + " " + message);
  }
  published.set(name, digest(body));
  log.pass("Published", name);
  return true;
}

for (const name of requiredNames) await upload(name);
for (const name of ['broto-x2.user.js', 'broto-inspektor.user.js']) {
  await upload(name);
}

let designSystemPublished = true;
for (const name of optionalNames) {
  designSystemPublished = (await upload(name, true)) && designSystemPublished;
}

let index = await fs.readFile(path.join(dir, "index.html"), "utf8");
if (!designSystemPublished) {
  index = index.replace('<a class="button" href="./design-system.html">Rod UI Studio ↗</a', "");
}
await upload("index.html", false, index);

// Verify actual served bytes, not merely successful upload responses.
for (const [name, expected] of published) {
  const response = await fetch(origin + "/" + pr + "/" + name + "?verify=" + expected, {
    cache: "no-store",
  });
  if (!response.ok || digest(Buffer.from(await response.arrayBuffer())) !== expected)
    throw Error("Preview integrity verification failed: " + name);
}
log.pass("Verified", String(published.size) + " artifacts");

// Never delete a newer PR from an older workflow.
const catalogResponse = await fetch(origin + "/manifest.json", { cache: "no-store" });
if (!catalogResponse.ok) throw Error("Cannot read preview catalog; retention skipped");
const catalog = await catalogResponse.json();
if (!Array.isArray(catalog.previews) || !catalog.previews.some((item) => item.pr === pr))
  throw Error("Current preview missing from catalog; retention skipped");
for (const previous of catalog.previews) {
  if (!Number.isSafeInteger(previous.pr) || previous.pr < 1 || previous.pr >= pr) continue;
  const response = await fetch(origin + "/_publish/" + previous.pr, {
    method: "DELETE",
    headers: { authorization: "Bearer " + token },
  });
  if (!response.ok) throw Error("Preview retention failed for PR " + previous.pr + ": " + response.status);
  log.pass("Removed older preview", "#" + previous.pr);
}

log.pass(
  "Preview available",
  `${origin}/${pr}/ ${designSystemPublished ? "(Rod UI Studio enabled)" : "(installer catalog only)"}`,
);
