import { AgentReporter } from "@rodkisten/uai/logger";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { build as viteBuild } from "vite";
import { materializeVersionedArtifacts } from "./versioned-artifacts.mjs";
const log = new AgentReporter("Hosting");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const manifest = JSON.parse(await fs.readFile(path.join(dist, "manifest.json"), "utf8"));
await materializeVersionedArtifacts(dist, manifest);
const isPreview = process.env.USERSCRIPTS_PREVIEW === "1";
// A matching workflow cache already contains the compiled Studio. Do not
// rebuild it for changes limited to the playground or hosting templates.
const cachedStudio = path.join(dist, "design-system.js");
const reuseStudio = process.env.USERSCRIPTS_REUSE_DESIGN_SYSTEM === "true";
if (reuseStudio) {
  const stats = await fs.stat(cachedStudio).catch(() => null);
  if (!stats?.isFile() || stats.size === 0) {
    throw new Error("Design-system cache reported a hit without a valid bundle");
  }
  log.skip("Design system", "Using cached design-system.js");
} else {
  execFileSync(process.execPath, [path.join(root, "build/design-system.mjs")], {
    cwd: root,
    stdio: "inherit",
  });
}
const assets = { "index.html": await fs.readFile(path.join(root, "hosting/index.html"), "utf8") };
assets["design-system.html"] = await fs.readFile(path.join(root, "hosting/design-system.html"), "utf8");
assets["design-system.js"] = await fs.readFile(path.join(dist, "design-system.js"), "utf8");
// Vite library mode extracts CSS modules into a separate stylesheet.
// Without this asset, Radix Dialog.Content is mounted but has no positioning or visible surface.
const designCss = await fs.readFile(path.join(dist, "design-system.css"), "utf8").catch(() => null);
if (designCss) assets["design-system.css"] = designCss;
const studioHash = createHash("sha256").update(assets["design-system.js"]).update(designCss ?? "").digest("hex").slice(0,16);
assets["design-system.html"] = assets["design-system.html"].replaceAll("/design-system.js", `/design-system.js?v=${studioHash}`).replaceAll("/design-system.css", `/design-system.css?v=${studioHash}`);
assets["studio-build.json"] = JSON.stringify({ sha: execFileSync("git", ["rev-parse", "HEAD"], {cwd:root, encoding:"utf8"}).trim(), studioHash });
assets["playground/ast-errors.html"] = await fs.readFile(
  path.join(root, "playground/ast-errors.html"),
  "utf8",
);
assets["playground/diagnostics.html"] = await fs.readFile(
  path.join(root, "playground/diagnostics.html"),
  "utf8",
);
assets["playground/inspector.html"] =
  '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/design-system.html#dom-inspector"><script>const target=new URL("/design-system.html",location.href);target.search=location.search;target.hash=location.hash||"dom-inspector";location.replace(target.href);</script><title>DOM Inspector · Studio</title><a href="/design-system.html#dom-inspector">Abrir Inspector no Studio</a></html>';

// Legacy Solid playgrounds are intentionally retired. Serve the React Studio instead.
const redirectToStudio =
  '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=/design-system.html"><title>Rod UI Studio</title><p><a href="/design-system.html">Abrir Rod UI Studio React</a></p></html>';
assets["playground/form-controls.html"] = redirectToStudio;
assets["playground/instagram-bookmark.html"] = redirectToStudio;
// Inject a single early collector into every HTML entrypoint, including redirects.
// Inline before application scripts so startup errors are captured without a second UI mount.
const captureSource = (await fs.readFile(path.join(root, "playground/capture.js"), "utf8")).replaceAll(
  "</script",
  "<" + String.fromCharCode(92) + "/script",
);
for (const [name, content] of Object.entries(assets)) {
  if (!name.endsWith(".html")) continue;
  if (!content.includes("<head>") && !content.includes("<html")) continue;
  const script = "<script>" + captureSource + "</script>";
  assets[name] = content.includes("<head>")
    ? content.replace("<head>", "<head>\n" + script)
    : content.replace(/(<meta[^>]*charset[^>]*>)/i, "$1" + script);
}

// Use a normal ESM build so TypeScript is split into an on-demand chunk.
// Library mode would otherwise force a single ~5 MB initial download.
const astDir = path.join(dist, "ast-errors-playground");
await viteBuild({
  configFile: false,
  root,
  base: "/playground/",
  build: {
    outDir: astDir,
    emptyOutDir: true,
    rolldownOptions: {
      input: path.join(root, "playground/ast-errors-app.js"),
      output: {
        entryFileNames: "ast-errors.js",
        chunkFileNames: "ast-errors-[name]-[hash].js",
        assetFileNames: "ast-errors-[name]-[hash][extname]",
      },
    },
    minify: true,
  },
});
for (const file of await fs.readdir(astDir)) {
  if (!/^ast-errors(?:-[a-zA-Z0-9_-]+)?(?:-[a-zA-Z0-9_-]+)?\.(?:js|css)$/.test(file)) continue;
  assets["playground/" + file] = await fs.readFile(path.join(astDir, file), "utf8");
}
if (isPreview) {
  const preview = JSON.parse(await fs.readFile(path.join(dist, "preview-manifest.json"), "utf8"));
  assets["manifest.json"] = JSON.stringify(preview);
  assets["preview/manifest.json"] = JSON.stringify(preview);
  assets["preview-manifest.json"] = JSON.stringify(preview);
  // Version the module URL so Safari cannot reuse a stale ESM module after deploy.
  // GitHub Pages has no per-file Cache-Control configuration.
  const buildRevision = (
    process.env.GITHUB_SHA ||
    execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim()
  ).slice(0, 12);
  assets["preview/index.html"] = assets["index.html"]
    .replaceAll("/manifest.json", "/preview/manifest.json")
    .replace("Userscripts CF · Instale seus scripts", "[PRE] Userscripts CF · Preview");
}
for (const file of await fs.readdir(dist)) {
  if (
    !/^(?:[a-z][a-z0-9-]*\.(?:(?:preview\.)?(?:user|meta))\.js|manifest\.json|versions\.json|SHA256SUMS)$/.test(
      file,
    )
  )
    continue;
  if (!isPreview && file.includes(".preview.")) continue;
  if (isPreview && file === "manifest.json") continue; // Keep the preview catalog, not the production manifest.
  if (isPreview && /\.(?:user|meta)\.js$/.test(file) && !file.includes(".preview.")) continue;
  assets[file] = await fs.readFile(path.join(dist, file), "utf8");
}
const releasesDir = path.join(dist, "releases");
const pendingReleaseDirs = [releasesDir];
while (pendingReleaseDirs.length) {
  const directory = pendingReleaseDirs.pop();
  if (!(await fs.stat(directory).catch(() => null))) continue;
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) pendingReleaseDirs.push(filename);
    else if (/^[a-z][a-z0-9-]*\.(?:user|meta)\.js$/.test(entry.name)) {
      assets[path.relative(dist, filename).split(path.sep).join("/")] = await fs.readFile(filename, "utf8");
    }
  }
}
for (const file of await fs.readdir(path.join(dist, "icons"))) {
  if (!/^[a-z][a-z0-9-]*\.svg$/.test(file)) continue;
  assets["icons/" + file] = await fs.readFile(path.join(dist, "icons", file), "utf8");
}
if (isPreview) {
  // GitHub Pages serves files directly, without the Cloudflare Worker handler.
  const pages = path.join(dist, "pages");
  await fs.rm(pages, { recursive: true, force: true });
  await fs.mkdir(pages, { recursive: true });
  for (const [name, content] of Object.entries(assets)) {
    const destination = path.join(pages, name);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, content);
  }
  await fs.writeFile(path.join(pages, "CNAME"), "userscripts-playground.migos.club\n");
  await fs.writeFile(path.join(pages, ".nojekyll"), "");
  log.pass("Prepared static GitHub Pages preview at dist/pages.");
}
if (!isPreview) {
  // Store identical payloads once while retaining every public URL.
  const payloads = [];
  const payloadIds = new Map();
  const routes = Object.create(null);
  for (const [name, content] of Object.entries(assets)) {
    if (!payloadIds.has(content)) {
      payloadIds.set(content, payloads.length);
      payloads.push(content);
    }
    routes[name] = payloadIds.get(content);
  }
  const code = `import {createHandler} from './handler.js';
const payloads=${JSON.stringify(payloads)};
const assets=Object.fromEntries(Object.entries(${JSON.stringify(routes)}).map(([name,id])=>[name,payloads[id]]));
const info=${JSON.stringify({ name: "Userscripts CF", version: manifest.version, baseURL: manifest.baseURL, downloads: manifest.scripts.map((s) => ({ id: s.id, install: manifest.baseURL + "/" + s.file, update: manifest.baseURL + "/" + s.metaFile })) })};
export default createHandler(assets,info);`;
  await fs.writeFile(
    path.join(root, "hosting/worker.mjs"),
    code,
  );
  log.pass("Prepared Cloudflare Worker with installable bundles.", `${Object.keys(routes).length} routes, ${payloads.length} unique payloads, ${(Buffer.byteLength(code) / 1024 ** 2).toFixed(2)} MiB`);
}
