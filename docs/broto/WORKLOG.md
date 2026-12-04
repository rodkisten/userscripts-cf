# Broto capability manifests — work log

## 2026-12-04 — kickoff

- Branch based on main a50d0215bf13df45ddb54c8ace1cd2eccaa07b9d.
- Recorded architecture, Safari single-file constraint, optional @require, explicit capability ownership and migration gates.
- Evidence inspected: core/runtime.ts, core/runtime-react.tsx, build/bundle-runtime.mjs, build/runtime-graph.mjs, modular storage and UI factories.
- Decision: draft PR, incremental migration; no production switch.
- Open question: Dock host availability vs duplication under isolated sandboxes; test before choosing external distribution.
- No implementation or new tests executed in this documentation commit.

## 2026-12-04 — isolated core foundation

- Added src/runtime/broto/capabilities/core.ts with explicit factories, dependency ordering, cycle/conflict rejection, inferred direct context and reverse cleanup.
- Added unit cases for deduplication, cycles, conflicts and partial initialization failure.
- Core has zero runtime imports; no existing entrypoint switched.
- Tests not yet executed; emitted baseline and compiler remain pending. Dependency factory context currently uses a neutral record; typed transitive context is a follow-up.

## 2026-12-04 — manifest foundation

- Orb typecheck of 3078c58 succeeded (job f271a1f6-0660-46c4-8cb8-5668e96e075f, exit 0, 53.6s, cleanup confirmed).
- Added typed defineScript/startScript and static Babel parser for literal metadata and imported factory calls; setup is not executed by parser.
- Added parser tests for aliases, dynamic metadata and spreads. New tests not yet executed. Parser does not yet verify factory module identity, resolve permissions or integrate codegen; no production switch.

## 2026-12-04 — Oxc migration

- Reuse native Oxc through existing Rolldown 1.2.19; declare direct dev dependency and reuse existing lock resolution. No second native parser binary.
- Added bounded shared parser cache and migrated manifest AST consumer to ESTree. Legacy Babel consumers remain pending parity tests.
- Previous typecheck failed TS2349 at optional setup cleanup; fixed with typeof guard. Previous test job failed image_unavailable before execution.
- Added cache invalidation test. Benchmark, resolver integration and new validation pending. AST diagnostic offsets currently replace line/column; improve location rendering next.

## 2026-12-04 — CI test discovery

- Moved new suites into tests/ and registered runtime/compiler projects in vitest.config.mjs; filenames match existing utility allowlist. Converted parser tests to Vitest.
- Orb job d3dde9ec-6143-49eb-924a-b2c7d25bdbd0 failed image_unavailable at ensuring_image, before command execution. No validation result claimed.
- Next: retry immutable runner validation and benchmark actual parser throughput.

## 2026-12-04 — benchmark and graph provenance

- Orb typecheck 2d634a9 succeeded, job fee6dce6-1b9b-445a-897a-e9c56838b063, exit 0, 46.6s, cleanup confirmed.
- Added alternating cold-cache parser benchmark with warmup, five measured rounds, median and parse failure reporting. No speed claim until executed. Added source graph edges and external import inventory; these are not emitted bundle attribution.
- Legacy graph parser remains Babel until parity validation. New benchmark and graph changes unvalidated.

## 2026-12-04 — graph parser parity

- Added opt-in Oxc engine to module-edge collector, retaining Babel default until tests pass.
- Added Vitest parity fixtures for type-only imports/exports, dynamic imports, require and TSX; registered compiler suite.
- Submitted Orb test job 9a5ffd30-8bfc-47d7-93d1-851fdd3f148d for preceding commit. Benchmark still not executed; no speed claims.

## 2026-12-04 — native graph promotion

- Orb job b3bf3813-69e5-4622-9106-ee1ef5c0edff at 7c6f850 passed: 296 tests, 23 files, 10 bundles, 46 artifacts, 68.3s total. Parser parity 4/4, manifest 3/3, capabilities 3/3.
- Promoted Oxc to default module-edge collector; Babel remains explicit reference for parity. Full build with new default pending.
- Baseline raw bytes: standalone 7055627, inspektor 1465889, x2 1570900. React DOM rendered bytes 462713 per sandbox target. Benchmark not yet run.

## 2026-12-04 — capability boundaries

- Restrict capability initialization context to direct declared dependencies, with frozen null-prototype context. Transitive and unrelated APIs no longer leak through initialization order.
- Added direct dependency isolation and script lifecycle/rollback tests. Registered runtime suite.
- No production userscript migrated yet; validation pending.

## 2026-12-04 — review hardening

- Typed `Capability.create` dependencies via `DependencyContext<Deps>`, added `NoInfer<C>` to `ScriptManifest.setup`, replaced non-null assertion with `BROTO E104`, preserved null-prototype frozen `ScriptContext`, aborted `signal` before `setup` cleanup, and enforced `@match` validation plus `__proto__` rejection in `defineScript` and `parseBrotoManifest`.
- Hardened `build/broto-manifest.mjs` (parenthesized default exports, sparse array / missing field diagnostics, relative/absolute source origin verification) and `build/source-parser.mjs` (`unambiguous` default `sourceType`, `sourceType`-keyed cache, `deepFreeze`).
- Hardened `.github/workflows/gemini-*.yml` and `.github/commands/gemini-*.toml` (removed `$GITHUB_ENV` shell writes, explicit `workflow_call` secrets, SHA-pinned actions, `refs/pull/<n>/head` checkout, fixed `gh issue list` union query and `[]` fallback, strict command regex, quoted `printf` placeholders).
- Verified: `pnpm run typecheck` (4/4), strict `tsc --ignoreConfig --strict --noEmit` on `src/runtime/broto/capabilities/*.ts` and `tests/runtime-broto-*.ts`, `pnpm run test:unit` (26 suites / 303 Vitest tests), `prettier --check` on touched files, and `tomllib` on `.github/commands/gemini-*.toml`. Remote Actions execution and full bundle build not run here.

## 2026-12-04 — static registry foundation
- Added build-only registry resolver for exact factory identity, transitive dependency closure, permission deduplication, option validation and fail-closed diagnostics. No runtime factory execution.
- Added compiler tests for closure, unknown/ambiguous factories, cycles, options and permission token injection. Registry descriptors for real capabilities and normalized import identity integration remain pending; no production entrypoint switched.
- Oxc default full suite succeeded at c411c24 (job a93ca3d5-2dd0-4b5c-b3af-af6920931dbb). New registry tests pending.

## 2026-12-04 — compiler composition
- Canonicalized relative and alias factory identities before registry resolution. Added minimal virtual entry generator importing only selected manifest and lifecycle runtime; bundler integration and lifecycle disposal wiring remain pending.
- Added compiler integration tests. Orb job 0737beda-1edd-45fe-b194-cb09a17063a8 passed at 00e72e8, exit 0, cleanup confirmed. Registry validation job 8c56b465-ca88-451d-9256-92c02f35b5b0 submitted.
- No production migration or bundle reduction claimed.

## 2026-12-04 — strict bundler foundation
- Added opt-in Vite IIFE build targeting Safari 15 with inline dynamic imports and fail-closed output audit: exactly one JS chunk, no external imports/assets, configurable forbidden retained modules, rendered-byte inventory.
- Registry full suite passed at ee739d0 (job 8c56b465-ca88-451d-9256-92c02f35b5b0). Added output audit unit tests; real pilot bundling, CSS embedding, lifecycle wiring and Safari execution pending. Legacy builds unchanged.

## 2026-12-04 — executable isolated pilot
- Added minimal DOM capability, canonical registry descriptor and actual manifest fixture. Integration test invokes Vite, rejects retained third-party/runtime/Dock modules, enforces 30 KB raw pilot budget and logs raw/gzip/brotli/module inventory.
- Pilot is a test fixture, not a production migration or feature-equivalent Inspektor. Safari execution and measurements pending. Existing build untouched.

## 2026-12-04 — installable artifact assembly
- Composed static manifest compilation, strict IIFE bundling and deterministic userscript metadata into buildBrotoArtifact. Added final artifact compression metrics and metadata injection tests plus real fixture build test.
- Strict bundler suite passed at 1c6a9b9 (job e94beaaa-3032-434c-9b93-89a1ad028963). Pilot job still running. Artifact is returned in memory; publishing, @require and browser execution remain pending.

## 2026-12-04 — pilot build fix
- Full suite at a5cbda9: 311 passed, 2 failed; both real builds failed UNRESOLVED_ENTRY because Vite normalizes the virtual library entry. Accept absolute entry path and use Rolldown codeSplitting false. Revalidation pending.

## 2026-12-04 — explicit output format
- Job 6f84717a passed entry resolution (six modules transformed) but failed E150 after two render passes. Explicitly constrain Rolldown output to one IIFE configuration and include output filenames/types in audit errors. Revalidation pending; no measured footprint yet.

## 2026-12-04 — verified isolated artifact and CLI
- Runner job 958b1e21-5446-4445-9749-76fb60a4f9f8 at 51079d1 passed all 313 tests / 29 suites, cleanup confirmed. Pilot JS 5545 bytes, gzip 1725, Brotli 1527; installable artifact 5702 / 1802 / 1568 bytes. Only core, manifest, DOM, pilot and virtual entry retained.
- Added opt-in CLI: `node build/broto-cli.mjs tests/fixtures/broto/pilot.ts dist/broto`. Writes .user.js and .manifest.json including resolved permissions and footprint. No production build integration or deployment. CLI execution still pending.

## 2026-12-04 — isolated I/O capabilities

- CLI foundation verified by full runner job edfda7c3-8127-420d-baa5-2ed971e7b8c0 at 50a7e1a: exit 0, cleanup confirmed (CLI itself was not exercised at that revision).
- Added native same-origin HTTP (no grants, no redirect following, abortable pending fetch) and manager-owned GM storage (modern/legacy get, set, delete; explicit grants; no page-storage fallback). Both independent of the legacy runtime.
- Registered isolated factories and added runtime tests for cancellation, URL boundary, missing GM APIs and preservation of falsy values; CLI integration test builds a separate I/O fixture and checks metadata/module isolation.
- This is not a security sandbox for arbitrary script code. Cross-origin GM HTTP, streaming body cancellation after headers, browser-manager execution, and production migration remain follow-ups. Runner job 6b04afb8-3e15-4d7c-8c2c-8770e49ae5a4 at f4c0343 passed full typecheck, build, unit and lab: 318 tests / 30 files, 46 legacy artifacts, exit 0, cleanup confirmed (118.4s). I/O CLI artifact: 7834 bytes / 2334 gzip / 2013 Brotli, six retained modules. DOM-only artifact unchanged at 5702 / 1802 / 1568 bytes.

## 2026-12-04 — privileged I/O, styles, script lifecycle and Dock client

- Added independently selected GM HTTP with literal exact-host connect metadata, anonymous HTTPS transport, bounded timeout, cancellation, and manager-reported redirect rejection. Manager redirect behavior and credentialed X2 transport still require browser validation.
- Added scoped cleanup and reference-counted DOM/ShadowRoot CSS; generated IIFEs own pagehide teardown (bfcache suspension preserved) and propagate cancellation into async capability initialization.
- Added Dock client compatible with existing registration events, independent of host React imports. Dedicated existing Dock remains necessary when only the client is selected; cross-sandbox behavior still needs Safari tests.
- Hardened residual output audit. New tests and artifact measurements pending.

## 2026-12-04 — React/Dock host and Inspektor candidate
- Extracted the sole ReactDOM root callsite into a neutral root-owner module (legacy runtime still uses it). Added isolated React portal capability and optional embedded existing Dock host plus client.
- Added an opt-in Inspektor capability entry retaining existing capture/panel implementation and match/exclude/run-at metadata. Legacy release and X2 remain unchanged until candidate verification and compatibility review.
- Added explicit pinned-Git-commit side-effect @require metadata (no external module mapping or runtime loader; browser-manager compatibility is unverified), and tests covering GM host policy, abort, CSS, Dock registrations, lifecycle and registry.
- Initial runner 0bc1a0aa at 4af67fc failed TypeScript on Dock literal inference and Happy DOM Window name collision; corrected both and added real candidate bundle test. Full validation pending; no Safari/production claims.

## 2026-12-04 — X2 candidate
- Narrowed X2's dependency contract to query, storage, HTTP, signal and disposal; extracted managed SDK construction with an explicit callback binder while preserving the legacy adapter.
- Added lifecycle-scoped TanStack Query capability and opt-in X2 entry with native + GM-first HTTP, declared exact connect hosts, credentialed same-origin opt-in, and no replay of uncertain mutations. Storage is isolated GM storage; existing namespace/data parity and live account behavior remain to be verified.
- Added strict bundle and transport tests. Neither candidate is selected by production build; no release, Safari, or feature parity claim.

- Runner a4b45035 at ef0f36b passed all four typecheck checks but failed the legacy emitted root audit: it still expected the old owner path. Updated both emitted ownership and build report validation to the neutral owner. Revalidation pending.

- Runner 3362f418 at cc2b179 failed TypeScript on BodyInit narrowing; explicitly restricted the GM adapter to string payloads. Added default strict boundaries and inline CSS compilation test. Revalidation pending.

- X2 candidate now wraps React portals with RuntimeMount using the exact same context object as its scoped store, preserving the existing useRuntime("x2") subscription contract.

- Runner e0c1bfb7 at cfd6d92 passed typecheck and legacy build, then 326/328 tests (two candidate bundle E151 failures). Added edge diagnostics and emitted AST verification: only inlined self-dynamic metadata can be ignored, actual residual runtime import remains forbidden. Revalidation pending.

## 2026-12-04 — verified strict candidate builds
- Orb runner 882e82d0-4dda-45d6-bfce-9326855fbd4e at e5161c6 succeeded: typecheck 4/4, full legacy build (10 targets, 46 artifacts), 328/328 Vitest tests in 31 files, lab passed, exit 0, cleanup confirmed (124.7s).
- Candidate artifact bytes / gzip / Brotli: DOM 6990 / 2137 / 1850; I/O 9131 / 2617 / 2267; Inspektor 1906341 / 448013 / 357049 (110 modules); X2 2155267 / 504397 / 403140 (220 modules). No residual runtime import or cross-userscript/legacy core retained.
- Same runner legacy distribution: Inspektor 1466023 / 298775 / 238575; X2 1571156 / 321778 / 253451. Candidate raw sizes are larger; the experimental candidates explicitly embed the Dock host while legacy individual targets do not (host only in standalone/dedicated Dock). Compression settings differ between builders, so compressed-size comparisons are indicative, not controlled. Do not claim size regression is entirely the Dock without an ablation measurement.
- Release gate: no production switch, aggregate migration or legacy removal until actual Safari/Tampermonkey behavior, Dock multi-world/single-host recovery, Inspektor capture/export, X2 existing storage migration and account/list parity are verified, and equivalent-host size comparisons are measured. Optional pinned side-effect @require is implemented; shared external module/global mapping and browser integrity validation are not implemented.

## Checklist

- [x] Architecture specification and work log
- [ ] Baseline emitted graph and per-target sizes
- [x] Typed capability contracts and resolver
- [x] Lifecycle and failure cleanup tests
- [x] AST manifest compiler and permission validation
- [x] Strict entrypoint generation and emitted graph audit
- [ ] Dock client/host split and Safari validation
- [ ] Inspektor pilot and TXT export regression
- [ ] X2 and remaining migrations
- [ ] Standalone/unified parity
- [ ] Legacy removal and release review

Each subsequent entry records commit, files, decisions, commands, actual results, metrics, blockers and next steps. Never mark an unexecuted test as passed.
