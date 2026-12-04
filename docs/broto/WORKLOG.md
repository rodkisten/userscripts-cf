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

## Checklist
- [x] Architecture specification and work log
- [ ] Baseline emitted graph and per-target sizes
- [ ] Typed capability contracts and resolver
- [ ] Lifecycle and failure cleanup tests
- [ ] AST manifest compiler and permission validation
- [ ] Strict entrypoint generation and emitted graph audit
- [ ] Dock client/host split and Safari validation
- [ ] Inspektor pilot and TXT export regression
- [ ] X2 and remaining migrations
- [ ] Standalone/unified parity
- [ ] Legacy removal and release review

Each subsequent entry records commit, files, decisions, commands, actual results, metrics, blockers and next steps. Never mark an unexecuted test as passed.
