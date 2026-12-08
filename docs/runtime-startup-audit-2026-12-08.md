# Runtime startup audit — 2026-12-08

## Incident
X/Twitter reportedly fails to load with standalone or individual scripts. Root cause not yet established by browser profiling.

## Inspected evidence
- `x2 (2).user.js` blob a10d045a170f7c7a042eeebd445b162a4c7293eb and `rod-dock.user.js` blob 836f2c4781d53c5aff95b58ff03a865a1a30bfea: metadata and first 320 lines inspected. Both use document-start and duplicate diagnostic prelude. Prelude reads localStorage synchronously, serializes history in microtasks, maintains IndexedDB snapshots and remote retry transport. Full generated bundle audit remains pending.
- `src/runtime/broto/monkey.ts`: every instrumented query enters reporting; native node brand descriptor was looked up per invocation; rate limiting follows bucket filtering, object allocation and map updates.
- `src/runtime/broto/dom-issue-transport.ts`: synchronous DOM event dispatch and replay up to 256 entries; history updated even for suppressed emissions.
- `src/runtime/dom-engine.ts`: existing LRU for one/all, native aliases bypass it; full-subtree mutation observer invalidates all entries. Native NodeList and live collection semantics must be preserved. Dynamic pseudo-class selectors cannot safely be cached solely using mutation observation.

## Decisions
Keep script-local DOM instrumentation. Suspend RodX Studio via manifest enabled:false while migrating features into X2. No global DOM prototype patches. Preserve diagnostic-first Dock.

## Work plan
1. Compare clean X, X2 only, Dock only, both, standalone; record navigation timing, long tasks, observer and event counts, network and errors. Test Safari and desktop.
2. Separate early network capture from deferred UI and persistence. Batch diagnostic delivery in bounded tasks, avoid synchronous replay bursts and duplicate producers. Keep local DOM issues local.
3. Optimize successful query fast path and repeated miss aggregation; cache metadata rather than DOM results by default. Preserve native errors, receiver semantics, live collections and dynamic selector correctness.
4. Evaluate shared DOM engine with explicit cacheable selectors and scoped invalidation; measure hit rate before enabling.
5. Add startup regression tests, typecheck on VPS, verify emitted artifacts and update path for previously installed RodX Studio. Do not publish until browser smoke test passes.

## Status
RodX Studio manifest disabled; native brand getter memoization implemented. No browser measurements or release verification yet.
