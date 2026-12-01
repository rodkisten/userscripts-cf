# RodX mount diagnostics plan and working log

Status: implementation complete; remote validation pending
Started: 2026-12-01  
Branch: `fix/runtime-dom-diagnostics`

## Goal

Restore visible RodX mounting on X/Twitter and make silent runtime failures observable across every userscript without leaking page data.

## Plan

1. Compare the published `rodx-studio.user.js` with the current source and trace the bootstrap from manifest matching through `module.init`, Broto owner resolution and React portal mounting.
2. Reproduce the silent failure in a runtime-level fixture and identify the first failed invariant.
3. Extend the shared DOM helper so failed `querySelector`, `querySelectorAll`, `closest` and equivalent context-owned lookups emit one bounded, deduplicated diagnostic event.
4. Extend the global diagnostic capture path so caught errors also emit a sanitized custom event readable by Inspektor.
5. Teach Inspektor to consume and present the shared diagnostic events without introducing a second event bus.
6. Add runtime/utility regression coverage, review Rod AST compatibility, typecheck and build RodX/Inspektor.
7. Update the workboard, push each cohesive commit with `[skip ci]`, then finish with one verified `[deploy]` commit and monitor CI.

## Safety and payload limits

- Never include cookies, tokens, element text, HTML, request bodies or arbitrary object serialization.
- Selector diagnostics contain only operation, bounded selector, script id, route pathname and occurrence count.
- Repeated misses are deduplicated and rate-limited to avoid flooding mutation-heavy pages.
- Native DOM prototypes are not monkey-patched. Feature source is routed through the existing `ctx.dom`/Rod AST boundary.

## Working log

### 2026-12-01 · Investigation started

- Downloaded the published installer: version `8.0.5`, 2,723,964 bytes.
- Confirmed the installer contains the global diagnostic prelude and `/error/capture` integration.
- Confirmed the repository already has `src/runtime/dom-engine.ts`, which is the correct shared abstraction to extend.
- Browser navigation to the raw `.user.js` was blocked by the browser client, but direct HTTPS download succeeded; investigation uses the exact published bytes.
- Current hypothesis: the owner-scoped runtime migration can throw before RodX registers a visible portal, while the outer generated wrapper captures the error remotely without exposing it to the page/Inspektor. A selector change remains a secondary hypothesis until bootstrap is traced.

### 2026-12-01 · Shared DOM diagnostics

- Traced RodX visibility to two gates: the workspace root renders nothing while closed, and the Dock only mounts on selected routes after finding `[data-testid="primaryColumn"]`.
- Added the shared `rod-diagnostics:event` contract with bounded selector/message/stack fields and no page content.
- Extended `ctx.dom` with diagnostic `querySelector`, `querySelectorAll`, scoped queries and `closest`, attributed to the active userscript id.
- DOM misses are deduplicated for five seconds per operation/selector and capped at 256 retained keys.

### 2026-12-01 · Global error bridge

- The generated userscript prelude now dispatches the same `rod-diagnostics:event` contract for every error captured by the global wrapper, `window.error` and `unhandledrejection`.
- The local event is emitted after the existing redaction/deduplication step, so Inspektor receives the sanitized record while `/error/capture` keeps its current remote behavior.

### 2026-12-01 · Inspektor integration

- Inspektor validates every shared diagnostic payload before accepting it.
- Valid errors and DOM misses appear in the Console tab and are also forwarded through the existing external `events` channel; malformed or oversized page events are discarded.

### 2026-12-01 · RodX mount cause and fix

- Root cause confirmed: the workspace root intentionally renders empty while closed, while `ensureDock()` unregistered every shared RodX action unless the route was Home/Search **and** X exposed the exact `[data-testid="primaryColumn"]` node.
- RodX actions now stay registered in the shared Dock independently of route/DOM timing. The inline timeline Dock retains its route guard but resolves a semantic fallback (`primaryColumn`, `main[role="main"]`, `main`, `[role="main"]`).
- Removed an owner-scope leak in the delayed identity retry by capturing the current Studio runtime before `setTimeout`, instead of calling imperative `useRuntime()` from the raw timer callback.

### 2026-12-01 · Compile-time DOM routing

- Reviewed `rod-ast.mjs`, `rod-ast-iife.mjs` and `rod-ast-cli.mjs`; the existing conservative document-query transform remains valid.
- Extended the Vite runtime-helper pass so `closest()` on inferred or explicitly typed Element bindings joins `querySelector()`/`querySelectorAll()` through `ctx.dom.scope(...)` for every userscript bundle.
- Optional chains and unknown receivers stay native to preserve JavaScript short-circuiting and avoid rewriting unrelated custom APIs.

### 2026-12-01 · Pipeline unblock

- Selective production build exposed an unrelated main-branch regression: the newly enabled `source-code` userscript was absent from the strict version registry, had a broken entrypoint export and created an unmanaged React root at module scope.
- Registered `source-code@8.0.0`, fixed its entrypoint and migrated mounting/disposal to the owning `ScriptContext` UI root and Dock lifecycle.
- Fixed the Vite config's stale `file-banners.mjs`/`fileBanner` import to the existing `file-banner.mjs`/`fileBanners` plugin; this was the next production-build blocker after registry validation.

## Verification log

- `pnpm exec vitest run --project runtime tests/runtime-dom-http.test.js` — 5 passed.
- `pnpm exec tsc --noEmit -p tsconfig.react.json` — passed.
- `pnpm exec vitest run --project runtime --project compiler tests/runtime-dom-http.test.js tests/runtime-diagnostics.test.js tests/runtime-helpers.test.js tests/rod-ast.test.mjs` — 205 passed.
- `pnpm run typecheck` — all 4 checks passed (RodX tokens, React-only, React root ownership and TypeScript).
- `node build/build.mjs --targets=rodx-studio,inspektor` — 2/2 targets built; RodX 2,728,815 bytes and Inspektor 742,346 bytes, one runtime-owned React root each.
- Generated bundles contain `rod-diagnostics:event`, the `runtime.dom` reporter and RodX's semantic primary-column fallback.
- Repository-wide `pnpm run format:check` remains red on 103 pre-existing files; every file changed by this work was formatted explicitly.
