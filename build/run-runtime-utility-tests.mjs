import { AgentReporter } from "@rodkisten/uai/logger";
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname } from "node:path";

const root = new URL("../tests/", import.meta.url);
const allowed =
  /(?:^|[-_.])(runtime|utilities|utility|utils|parser|codemod|ast|storage|config|build|pr-ci-scope)(?:[-_.]|$)/i;
const prohibited =
  /(?:component|userscript|solid|react-ui|design-system|visual|render|integration|boot|feature|benchmark|playground|shadow-mount|inspection-build|summary)/i;
const log = new AgentReporter("Runtime utility tests");
const suites = [];

async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (/\.test\.[cm]?[jt]sx?$/.test(entry.name)) {
      const relativePath = relative(root.pathname, path).replaceAll("\\", "/");
      if (allowed.test(entry.name) && !prohibited.test(relativePath) && relativePath !== "build.test.js") {
        suites.push("tests/" + relativePath);
      }
    }
  }
}
await walk(root.pathname);
suites.sort();
// Explicit paths are restricted to the runtime/utility allowlist.
const candidates = process.argv.slice(2).includes("--candidates");
const requested = [
  ...new Set(
    process.argv
      .slice(2)
      .filter((arg) => arg !== "--candidates")
      .map((path) => path.replace(/^\.\//, "").replaceAll("\\", "/")),
  ),
];
const selected = candidates
  ? requested.filter((path) => suites.includes(path))
  : requested.length
    ? requested
    : suites;
if (candidates && !selected.length) {
  log.skip("No eligible runtime/utility candidates");
  process.exit(0);
}
const invalid = selected.filter((path) => !suites.includes(path));
if (invalid.length || !selected.length) {
  log.fail("Invalid or empty runtime/utility suite selection", invalid.join(", "));
  process.exit(2);
}
const runnable =
  process.env.AST_UNIT_DELEGATED === "true"
    ? selected.filter((path) => path !== "tests/rod-ast.test.mjs")
    : selected;
if (runnable.length !== selected.length) log.skip("AST unit suite", "Delegated to required ast-tests job");
if (!runnable.length) process.exit(0);
log.info("Runtime and utility suites", String(runnable.length));
log.kvTable(runnable.map((suite, index) => [String(index + 1), suite]));
const require = createRequire(import.meta.url);
const vitest = join(dirname(require.resolve("vitest/package.json")), "vitest.mjs");
const startedAt = Date.now();
const result = spawnSync(
  process.execPath,
  [
    vitest,
    "run",
    "--project",
    "runtime",
    "--project",
    "compiler",
    "--project",
    "tooling",
    "--project",
    "runtime-integration",
    ...runnable,
  ],
  {
    stdio: "inherit",
  },
);
if (result.error) log.fail(result.error.message);
log.summary(result.status === 0 && !result.error ? "success" : "fail", {
  Suites: runnable.length,
  Duration: `${Date.now() - startedAt}ms`,
  Exit: result.status ?? "none",
});
process.exit(result.status ?? 1);
