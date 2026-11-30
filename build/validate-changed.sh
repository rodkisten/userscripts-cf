#!/usr/bin/env bash
# Selective validation for local use and GitHub Actions.
# Usage: bash build/validate-changed.sh plan|run
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:-run}"
case "$mode" in
  plan)
    : "${GITHUB_OUTPUT:=/dev/stdout}"
    : "${EVENT_NAME:=push}"
    : "${BEFORE_SHA:=}"
    : "${PR_BASE_SHA:=}"
    : "${PR_HEAD_SHA:=}"
    : "${SCOPE:=changed}"
    set -euo pipefail
    if [[ "$EVENT_NAME" == pull_request && -n "${PR_TITLE:-}" ]]; then
      scope_json="$(node build/pr-ci-scope.mjs)"
      echo "matrix=$(node -p 'JSON.stringify(JSON.parse(process.argv[1]).matrix)' "$scope_json")" >> "$GITHUB_OUTPUT"
      if [[ "$(node -p 'JSON.parse(process.argv[1]).explicit' "$scope_json")" == true ]]; then
        echo "full=false" >> "$GITHUB_OUTPUT"
        echo "run=true" >> "$GITHUB_OUTPUT"
        echo "Explicit PR-title CI scope detected."
        exit 0
      fi
    fi
    if [[ "$EVENT_NAME" == workflow_dispatch && "$SCOPE" == all ]]; then
      echo "full=true" >> "$GITHUB_OUTPUT"
      echo "run=true" >> "$GITHUB_OUTPUT"
      exit 0
    fi
    if [[ "$EVENT_NAME" == workflow_dispatch && "$SCOPE" == changed ]]; then
      BASE="$(git rev-parse HEAD^ 2>/dev/null || true)"
    elif [[ "$EVENT_NAME" == pull_request ]]; then
      BASE="$(git merge-base "$PR_BASE_SHA" "$PR_HEAD_SHA")"
    else
      BASE="$BEFORE_SHA"
    fi
    if [[ -z "$BASE" || "$BASE" =~ ^0+$ ]] || ! git cat-file -e "$BASE^{commit}" 2>/dev/null; then
      echo "full=true" >> "$GITHUB_OUTPUT"
      echo "run=true" >> "$GITHUB_OUTPUT"
      exit 0
    fi
    git diff --name-only --diff-filter=ACMRT "$BASE" "${PR_HEAD_SHA:-HEAD}" > changed-files.txt
    cat changed-files.txt
    if [[ ! -s changed-files.txt ]]; then
      echo "run=false" >> "$GITHUB_OUTPUT"
      exit 0
    fi
    if ! grep -Eq '^(src/|tests/|build/|labs/|playground/|public/|migration/|package\.json$|pnpm-lock\.yaml$|tsconfig|vite\.config\.|\.github/workflows/)' changed-files.txt; then
      echo "run=false" >> "$GITHUB_OUTPUT"
      exit 0
    fi
    echo "run=true" >> "$GITHUB_OUTPUT"
    # Build tooling, shared runtime and dependency changes can affect every script.
    if grep -Eq '^(build/|src/(runtime/|core/|config/|styles/|selectors\.|assets/)|package\.json$|pnpm-lock\.yaml$|vite\.config\.|tsconfig|migration/)' changed-files.txt; then
      echo "full=true" >> "$GITHUB_OUTPUT"
    else
      echo "full=false" >> "$GITHUB_OUTPUT"
    fi
    ;;
  run)
    : "${GITHUB_STEP_SUMMARY:=/dev/null}"
    set -euo pipefail
    # Explicit PR title scope replaces automatic test/build selection.
    if [[ -n "${PR_TITLE:-}" ]]; then
      scope_json="$(node build/pr-ci-scope.mjs)"
      explicit="$(node -p 'JSON.parse(process.argv[1]).explicit' "$scope_json")"
      if [[ "$explicit" == true ]]; then
        echo "::group::PR title CI scope"
        echo "$scope_json"
        mapfile -t scoped_tests < <(node -e 'const x=JSON.parse(process.argv[1]);for(const t of x.tests||[])console.log(t)' "$scope_json")
        mapfile -t scoped_builds < <(node -e 'const x=JSON.parse(process.argv[1]);for(const t of x.builds||[])console.log(t)' "$scope_json")
        if (( ${#scoped_builds[@]} )) && [[ "${scoped_builds[0]}" != none ]]; then
          if [[ "${scoped_builds[0]}" == all ]]; then
            # "all" is intentionally a single full build in this job, never a matrix target.
            pnpm run build
            unset RUNTIME_TEST_SKIP_DIST
          elif [[ "${SCOPED_BUILDS_MATRIX:-false}" != true ]]; then
            targets="$(IFS=,; echo "${scoped_builds[*]}")"
            node build/build.mjs "--targets=$targets"
          fi
        fi
        if (( ${#scoped_tests[@]} )) && [[ "${scoped_tests[0]}" != none ]]; then
          if [[ "${scoped_tests[0]}" == all ]]; then
            pnpm run test:unit
          else
            pnpm run test:unit # Explicit scope must not re-enable UI/userscript tests
          fi
        fi
        {
          echo "### Explicit PR-title validation"
          echo '```json'
          echo "$scope_json"
          echo '```'
          echo "Other required checks remain independently enforced."
        } >> "$GITHUB_STEP_SUMMARY"
        echo "::endgroup::"
        exit 0
      fi
    fi
    if [[ "${FULL:-false}" == true ]]; then
      echo "Shared infrastructure changed: running full validation."
      pnpm run typecheck
      if [[ -f changed-files.txt ]]; then
        node build/check-style.mjs --changed --files-from=changed-files.txt
      else
        pnpm run lint
      fi
      export RUNTIME_TEST_SKIP_DIST=true
      # Full validation checks all shared contracts, but only builds affected bundles
      # unless the bundler/dependency configuration itself changed.
      if [[ -f changed-files.txt ]] && ! grep -Eq '^(build/(build\\.mjs|runtime-graph\\.mjs|run-runtime-utility-tests\\.mjs)|package(-lock)?\\.json$|userscripts\\.config\\.js$|vite\\.config\\.)' changed-files.txt; then
        node --input-type=module <<'NODE'
import fs from "node:fs/promises";
import definitions from "./build/userscript-manifests.mjs";
import { analyzeRuntimeGraph } from "./build/runtime-graph.mjs";
const changed = (await fs.readFile("changed-files.txt", "utf8")).trim().split("\\n").filter(f => f.startsWith("src/"));
const affected = [];
for (const definition of definitions) {
  const graph = await analyzeRuntimeGraph(definition.entry);
  if (changed.some(file => graph.files.includes(file))) affected.push(definition.id);
}
const targets = [...new Set(affected.flatMap(id => [id, ...(definitions.find(d => d.id === id)?.unified === false ? [] : ["unified"])]))];
console.log("Affected userscript builds:", targets.join(", ") || "(none)");
if (targets.length) {
  const { spawnSync } = await import("node:child_process");
  const result = spawnSync(process.execPath, ["build/build.mjs", `--targets=${targets.join(",")}`], { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}
NODE
      else
        echo "Bundler or dependency configuration changed: building all userscripts."
        pnpm run build
        unset RUNTIME_TEST_SKIP_DIST
      fi
      # Only runtime and utility suites are permitted (docs/testing-policy.md).
      pnpm run test:unit
      pnpm run test:lab
      node build/hosting.mjs
      exit 0
    fi
    mapfile -t files < changed-files.txt
    source_changed=false
    tests_changed=false
    build_needed=false
    lab_changed=false
    hosting_changed=false
    for file in "${files[@]}"; do
      case "$file" in
        src/*) source_changed=true; build_needed=true ;;
        tests/*.test.*) tests_changed=true ;;
        labs/*) lab_changed=true ;;
        playground/*|public/*) hosting_changed=true; build_needed=true ;;
      esac
    done
    # Fail fast on TypeScript errors before spending time bundling.
    # Integration tests still build fresh dist/ before running.
    mapfile -t changed_tests < <(printf '%s\n' "${files[@]}" | grep -E '^tests/.*\.test\.[cm]?[jt]sx?$' || true)
    if (( ${#changed_tests[@]} )) && printf '%s\n' "${changed_tests[@]}" | grep -Eq '(integration|integrated|boot|standalone|page-repl).*\.test\.'; then
      build_needed=true
    fi
    # Typecheck after the build so UI previews can still be generated independently.
    # The dedicated playground workflow step also runs with always().
    if [[ "$source_changed" == true ]]; then
      pnpm run typecheck
      if [[ -f changed-files.txt ]]; then
        node build/check-style.mjs --changed --files-from=changed-files.txt
      else
        pnpm run lint
      fi
    fi
    # Resolve transitive source dependencies using the same graph as the bundler.
    # A shared source file can affect multiple independently installed scripts.
    if [[ "$source_changed" == true ]]; then
      node --input-type=module <<'NODE'
import fs from 'node:fs/promises';
import definitions from './build/userscript-manifests.mjs';
import { analyzeRuntimeGraph } from './build/runtime-graph.mjs';
const changed = (await fs.readFile('changed-files.txt', 'utf8')).trim().split('\n').filter(f => f.startsWith('src/'));
const affected = [];
const reasons = {};
for (const definition of definitions) {
  const graph = await analyzeRuntimeGraph(definition.entry);
  const matches = changed.filter(file => graph.files.includes(file));
  if (matches.length) {
    affected.push(definition.id);
    reasons[definition.id] = matches;
  }
}
const report = { changed, affected, reasons, targets: [...new Set(affected.flatMap(id => [id, ...(definitions.find(d => d.id === id)?.unified === false ? [] : ['unified'])]))] };
await fs.writeFile('affected-userscripts.json', JSON.stringify(report, null, 2) + '\n');
console.log('Affected userscripts:', affected.join(', ') || '(no graph matches)');
const summary = ['#### Dependency graph', ...affected.map(id => '- \`' + id + '\` ← ' + reasons[id].map(f => '\`' + f + '\`').join(', '))];
await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
NODE
    fi
    export RUNTIME_TEST_SKIP_DIST=true
    if [[ "$build_needed" == true ]]; then
      # Full bundles remain necessary for dist-driven integration tests.
      if [[ "$source_changed" == true ]] && [[ -f affected-userscripts.json ]] && ! printf '%s\n' "${changed_tests[@]}" | grep -Eq '(integrated|boot|standalone|page-repl).*\\.test\\.'; then
        targets="$(node -p 'require("./affected-userscripts.json").targets.join(",")')"
        if [[ -n "$targets" ]]; then
          echo "Building affected targets: $targets"
          node build/build.mjs "--targets=$targets"
        else
          echo "No affected userscript entrypoints; skipping bundle build."
        fi
      else
        pnpm run build
        unset RUNTIME_TEST_SKIP_DIST
      fi
    fi
    selected_tests=("${changed_tests[@]}")
    if [[ "$source_changed" == true ]]; then
      mapfile -t changed_sources < <(printf '%s\n' "${files[@]}" | grep '^src/' || true)
      if (( ${#changed_sources[@]} )); then
        # --related runs only graph-linked tests. Dist-driven suites are added below.
        mapfile -t related_tests < <(pnpm exec vitest related "${changed_sources[@]}" --listTests --passWithNoTests --exclude '**/runtime-startup-benchmark.test.js' 2>/dev/null | grep -E 'tests/.*\.test\.[cm]?[jt]sx?$' || true)
        selected_tests+=("${related_tests[@]}")
      fi
      if [[ -f affected-userscripts.json ]]; then
          mapfile -t affected_ids < <(node -p 'require("./affected-userscripts.json").affected.join("\n")')
          for id in "${affected_ids[@]}"; do
            if [[ -d "tests/userscripts/$id" ]]; then
              while IFS= read -r test_file; do selected_tests+=("$test_file"); done < <(find "tests/userscripts/$id" -type f -name '*.test.*')
            fi
          done
      fi
    fi
    # Test files named after a userscript directory are selected automatically.
    # Folder-based suites are selected from affected runtime dependency graphs.
    if (( ${#selected_tests[@]} )); then
      mapfile -t unique_tests < <(printf '%s\\n' "${selected_tests[@]}" | sed -E 's|^.*(/tests/)|tests/|' | sort -u)
      echo "Selected tests: ${unique_tests[*]}"
      if [[ "${SCRIPT_TESTS_SEPARATE:-false}" == true ]]; then
        mapfile -t unique_tests < <(printf '%s\\n' "${unique_tests[@]}" | grep -Ev '^tests/userscripts/[^/]+/' || true)
      fi
      if (( ${#unique_tests[@]} )); then
        pnpm run test:unit # Preserve the runtime/utility-only test policy
      fi
    fi
    if [[ "$lab_changed" == true ]]; then pnpm run test:lab; fi
    if [[ "$hosting_changed" == true ]]; then
      node build/hosting.mjs
    fi
    {
      echo "### Selective validation"
      echo '| Check | Enabled |'
      echo '|---|---|'
      echo "| Typecheck and lint | $source_changed |"
      echo "| Build | $build_needed |"
      echo "| Vitest candidates | ${#selected_tests[@]} |"
      echo "| Lab | $lab_changed |"
      echo "| Hosting | $hosting_changed |"
      echo ''
      echo 'Changed files:'
      sed 's/^/- `/; s/$/`/' changed-files.txt
    } >> "$GITHUB_STEP_SUMMARY"
    ;;
  *) echo "Usage: $0 plan|run" >&2; exit 2 ;;
esac

