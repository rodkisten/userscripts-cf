# Broto capability manifests

Status: proposed, incremental migration. 2026-12-04.

## Goals and constraints
Each userscript owns its dependency graph. Source is modular TypeScript; distribution is one classic IIFE .user.js per target, compatible with Safari/Tampermonkey. No runtime remote import(), ESM chunks, eval-based loader or mandatory external network loader. Optional @require is the only external code mechanism, disabled by default; immutable versioned URLs, deterministic ordering, explicit opt-in and Safari validation required. No per-script package.json or separate configuration. Preserve existing metadata comments during migration; eventually derive metadata from the entrypoint without duplication. React-only UI, CodeMirror 6, existing GM-first HTTP fallback, one Dock per page, diagnostics and disposal remain requirements.

## Evidence
src/core/runtime.ts imports QueryClient and GM, HTTP, clipboard, DOM, menu, toaster, storage and UI factories. build/bundle-runtime.mjs selects full React runtime for dynamic analysis or Dock and uses storage/menu/toaster shims. build/runtime-graph.mjs walks local AST imports and runtime usage; it is not proof of emitted dependency ownership. src/runtime/vendor/storage.ts has a global IIFE side effect. Dock deduplication at mount time does not deduplicate bytes. Do not assume every occurrence of React or Radix is waste; measure provenance first.

## API (proposed)
```ts
import { defineScript } from "@/broto/core";
import { http } from "@/broto/http";
import { storage } from "@/broto/storage";
export default defineScript({
  id: "example",
  matches: ["https://example.com/*"],
  capabilities: { http: http({ connect: ["example.com"] }), storage: storage() },
  setup(ctx) { /* inferred capability APIs */ },
});
```
Capabilities are explicit imported factories, with stable IDs, typed options, dependencies, permission requirements, initialization and disposal. Core has only lifecycle, abort, cleanup and neutral contracts; no React, storage, Query, toast or editor imports. Context exposes only declared capabilities plus core. Transitive dependencies initialize in topological order; dispose in reverse order, including partial initialization failures. Reject cycles, duplicate conflicting IDs, unknown capabilities and missing required options. No global mutable registry that imports all factories. Type-only imports must not create runtime edges.

## Compiler
Reuse Babel parser and existing graph tooling. Parse manifest metadata and capability calls without executing source in Node. Initially accept literal object, arrays, strings, booleans and statically imported named factories; reject computed keys, spread and unresolved expressions in declarative fields with source locations. Setup is unrestricted TypeScript. Resolve capability dependencies and permission union deterministically; validate grants/connect against policy and existing metadata. Do not broaden @match, @connect or grants silently. Generate target-specific entrypoint with only selected factories. Legacy targets retain current path until migrated; strict targets fail closed rather than falling back to full runtime. Standalone/unified use union of selected graphs, deduplicated per execution world; preserve routing and sandbox/page bridge.

## Distribution
Vite/Rolldown emits classic IIFE, no external chunks or unresolved imports. Inline by default. Optional @require requires explicit external mapping, version/hash, ordered dependencies, compatible globals, integrity verification where manager supports it, and same React/ReactDOM/JSX instance per sandbox. No assumption of shared globalThis or shared memory. Lazy initialization is allowed but does not imply smaller bytes. Preserve existing debug/minification policy and metadata headers.

## Dock
Split client (registration/events), host (React UI/Inspector) and discovery protocol. Client must not import host. Every script retains Dock access. Under single-file restriction, host can be embedded in each script that must work alone, or provided by explicit @require / dedicated installed host after Safari tests. A single mounted host is not proof of byte deduplication. Do not remove default Dock functionality to improve metrics. Test simultaneous startup, teardown, navigation, sandbox boundaries, stale host and recovery; validate untrusted page events.

## Audit and acceptance
Capture baseline per target/world: raw, gzip, brotli bytes, emitted module rendered lengths, external requirements and import chains. Distinguish source graph from actual emitted graph. Report unexpected dependencies with shortest importer chain and source location. Strict targets enforce forbidden edges and package budgets; legacy report-only until migration. Verify no cross-userscript imports, no runtime-heavy imports from core, no unexpected chunks, no unresolved imports, deterministic manifests, permission parity, syntax and React root ownership. Add unit tests for resolver, cycles, ordering, disposal, AST rejection, permissions and emitted graph fixtures. Run existing typecheck/unit/build via Orb; test Safari iPhone manually before rollout. Compare individual and aggregate bundles, including @require bytes separately. No arbitrary size claim until baseline measured.

## Migration
1. Document and capture baseline; inventory current entrypoints and metadata.
2. Implement isolated typed core and resolver with tests, no production switch.
3. Implement manifest parser/codegen and strict emitted graph gate.
4. Separate Dock client/host while preserving default availability.
5. Pilot Inspektor, verify capture/export and Safari.
6. Migrate X2, GoneWild, remaining scripts one by one; compare size and behavior.
7. Validate aggregate builds and optional @require experiment.
8. Remove obsolete flags, shims and legacy contracts only after parity.

Rollback: revert individual target migration to legacy entrypoint; keep old release artifacts and metadata. No main merge or production rollout before review and validation.
