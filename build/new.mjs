import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [id, url] = process.argv.slice(2);
if (!/^[a-z][a-z0-9-]*$/.test(id || "") || !url) {
  throw Error("Use: pnpm run new -- meu-script https://site.com/*");
}

const { matchURL } = await import("../src/core/match.js");
matchURL(url, "https://example.com/");

const directory = path.join(root, "src/userscripts", id);
await fs.mkdir(directory);
await Promise.all([
  fs.writeFile(
    path.join(directory, "index.js"),
    `export default {
  init(ctx) {
    console.info(${JSON.stringify(id)}, ctx.url.href);
  },
};
`,
  ),
  fs.writeFile(
    path.join(directory, "manifest.js"),
    `/** @userscript ${id} */
export default {
  name: ${JSON.stringify(id)},
  matches: [${JSON.stringify(url)}],
  exclude: [],
};
`,
  ),
]);

console.log(`Created src/userscripts/${id}/index.js and manifest.js`);
