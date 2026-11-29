import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { AgentReporter } from "@rodkisten/uai/logger";

const log = new AgentReporter("Typecheck");
log.banner();

const checks = [
  ["RodX CSS tokens", ["build/check-rodx-style.mjs"]],
  ["React only", ["build/check-react-only.mjs"]],
  ["React root ownership", ["build/check-react-root-ownership.mjs"]],
  ["TypeScript", ["node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false", "-p", "tsconfig.json"]],
];

const results = [];
for (const [name, args] of checks) {
  await log.step(name, async (step) => {
    const start = Date.now();
    const result = spawnSync(process.execPath, args, { stdio: "inherit" });
    const passed = result.status === 0 && !result.error;
    if (result.error) step.fail(result.error.message);
    if (result.signal) step.fail("Interrupted by " + result.signal);
    results.push({ name, passed, ms: Date.now() - start });
    if (!passed) throw new Error(`${name} failed`);
  }).catch(() => {});
}
const summary = [
  "## Typecheck",
  "",
  "| Check | Result | Duration |",
  "| --- | --- | --- |",
  ...results.map(
    ({ name, passed, ms }) => "| " + name + " | " + (passed ? "PASS" : "FAIL") + " | " + ms + " ms |",
  ),
].join("\n");
log.summary(results.every(({ passed }) => passed) ? "success" : "fail", {
  Checks: results.length,
  Passed: results.filter(({ passed }) => passed).length,
});
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
process.exitCode = results.every(({ passed }) => passed) ? 0 : 1;
