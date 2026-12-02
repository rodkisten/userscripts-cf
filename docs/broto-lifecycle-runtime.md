# Broto Lifecycle Runtime — RFC 001

Status: proposed · 2026-12-02

## Goal and scope

Shared infrastructure for every userscript, not a RodX-specific bootstrap. Registering a feature must not execute its setup. Preserve existing Broto ownership and disposal primitives; audit their actual contracts before implementation. No unrelated bundle optimization or UI migration in this PR.

## Public API (proposed)

```ts
runtime.register({
  id: "rodx.feed.filters",
  scope: "route",
  priority: "interactive",
  match: ({ pathname }) => pathname === "/home",
  setup(ctx) {
    const filters = initializeFeedFilters(ctx);
    ctx.onDispose(() => filters.destroy());
  },
});
```

Registration returns an unregister handle. IDs are unique per runtime. Setup may return a cleanup function or a promise of one. Context exposes signal, owner, URL snapshot, optional element, and owned cleanup registration. Helpers for listeners, effects, timers and observers reuse Broto facilities where available.

## Scope and scheduling

| Scope       | Activation                 | Disposal                                                |
| ----------- | -------------------------- | ------------------------------------------------------- |
| global      | Runtime start or demand    | Runtime shutdown                                        |
| route       | URL predicate matches      | Predicate ceases to match or explicit route key changes |
| element     | Matching connected element | Element removed or owner disposed                       |
| interaction | Explicit activation/open   | Close or owner disposal                                 |

Idle is a scheduling priority, not a lifetime. Priorities: critical, interactive, visible, on-demand, idle. Visible uses shared IntersectionObserver when available. Critical capture and Dock shell must not wait for unrelated features. Cooperative batches target 8 ms, not a hard guarantee; use task yields and idle fallback compatible with Safari. No remote ESM imports required.

## State machine and ownership

Registered → scheduled → initializing → active → disposing → dormant. Failed and cancelled are explicit states. Each activation owns an AbortController and generation token. Cancel queued work immediately; abort in-flight work; discard stale completions and run late cleanup exactly once. Dispose children before parents, dependents before dependencies, cleanup in reverse registration order. Isolate cleanup failures. Repeated activation/disposal is idempotent. No implicit infinite retry; explicit retry or new eligibility transition.

Dependencies are declared by ID, validated for missing IDs and cycles before activation. Shared dependencies remain active while required by eligible consumers; global services persist according to their own scope. Reject incompatible lifetime dependencies or define explicit ownership. Failures block dependents, not unrelated features.

## Navigation

One shared observer per execution realm for pushState, replaceState and popstate; hashchange when relevant. Preserve native method receiver, arguments, return values and exceptions. Deduplicate URL changes; reconcile eligibility rather than restarting all features. Route key is optional and explicitly selects when a still-matching feature must restart. Restore wrappers only if still owned by runtime. Handle pagehide/pageshow and BFCache without duplicate registrations. Cross-realm bridge must be explicit and avoid duplicate observers.

## DOM

Shared MutationObserver batches added/removed nodes, avoids full-document rescans per mutation, and tracks element identity. Reconcile moves before disposal; disconnected elements release resources. One instance per feature/element pair. Handle relevant attribute changes with bounded observation. Shadow roots require explicit registration. Disconnect observers on shutdown.

## Diagnostics and performance

Emit feature.register, feature.activate, feature.ready, feature.dispose, feature.error, feature.slow, route.enter and route.leave with feature ID, scope, activation reason, generation, duration and resource counts where measurable. Local diagnostics must survive remote delivery failure. Redact sensitive URLs and payloads; bound queues and aggregate repeats. Manage receives sampled summaries, not every DOM event. Inspektor lifecycle view is a future consumer, not a dependency of core.

## Migration guidance (future PRs)

Dock shell, network capture, diagnostics and player manager: global. Individual players, tweet enhancements and media guards: element. Feed filters, search and profile tools: route. Editor, preferences, Deck panels and Inspektor UI: interaction. Cloud sync: idle scheduling with explicit owner. These classifications are provisional pending dependency audit. Imports must not mount UI or create unmanaged listeners, timers or observers. Keep current userscripts working until individually migrated.

## Delivery and acceptance

1. Audit Broto owner, scope, cleanup and diagnostic APIs; document compatibility.
2. Implement registry, dependency validation, generation-safe activation and disposal.
3. Implement navigation and DOM services with injectable browser adapters.
4. Implement scheduler, cancellation, diagnostics and public exports.
5. Unit tests: registration is lazy; route transitions and query changes; rapid navigation; async cancellation and late cleanup; dependency cycles and shared ownership; element moves/removals; repeated open/close; error isolation; wrapper restoration; bounded queues.
6. Verify typecheck, unit tests, build and Safari/Tampermonkey IIFE compatibility. Measure registration/setup latency and retained resources before claiming performance gains.

Non-goals: rewriting Broto reactivity, changing existing userscript behavior, remote code splitting, bundler bariatrics, Manage backend changes, or UI redesign. Follow-up migrations must be separate PRs.

## Existing Broto contracts (audit)

- `createOwnerScope({ parent, name })` creates a persistent child scope; `run` restores the synchronous owner stack and rejects disposed owners. Capture the owner explicitly across async boundaries.
- `onOwnerCleanup` registers cleanup only while an active, undisposed owner exists. Feature context must support explicit late cleanup registration without relying on ambient context.
- `disposeOwner` disposes descendants first and runs cleanup in reverse order. Unhandled cleanup errors are rethrown in a microtask; feature-owned cleanup must catch/report errors locally.
- `createOwner` silently falls back to a root for disposed parents. Registry must reject activation under a disposed parent instead.
- `createScriptRuntimeScope` provides ScriptContext on the parent; child scopes inherit it. `bindRuntimeCallback(callback, context)` resolves the script owner rather than the feature owner, so feature callbacks must bind their own owner explicitly.
- Existing ScriptContext resource helpers require a separate audit before claiming feature-scoped disposal. Do not assume inherited script-level listeners are feature-owned.

## Temporary focused CI

The branch-only workflow `.github/workflows/broto-lifecycle-temporary.yml` runs on every push to `feat/broto-lifecycle-runtime`, including draft PR development. It cancels superseded runs and checks lifecycle, related runtime/store tests and TypeScript without formatting, commits or deployment. Remove the temporary workflow before merging PR #161. Manual dispatch is available if GitHub recognizes the workflow on the default branch; branch pushes are the primary trigger.

## DOM and Inspektor hardening (2026-12-02)

- The shared document MutationObserver batches child-list and attribute changes. `IncrementalElements` caches matching elements per feature and updates the cache from added/removed subtrees. Simple selectors do not re-query the document on ordinary mutations; attribute changes to an ancestor rescan descendants only when the selector depends on ancestry.
- Moves within the same mutation batch retain element identity. Removed nodes are discarded after checking final connectivity. Complex structural selectors (`:has`, positional siblings, `:empty`, and sibling combinators) intentionally fall back to a conservative full query on relevant mutations.
- The Inspektor launcher and React panel use separate nonmodal manual-popover surfaces, each attached directly to `document.documentElement` with a maximum-z-index fallback. The panel stays in the shared React portal runtime and has its own isolated ShadowRoot stylesheet. The launcher restores its dragged position and a document observer reattaches a detached surface.
- Top Layer is not an absolute guarantee against later native dialogs, browser chrome, fullscreen or user-agent restrictions. Later competing entries trigger best-effort promotion; user testing in Safari/Tampermonkey remains required.
- The focused suite now exercises DOM mutation/reparenting, ancestor attributes, observer-driven element activation/disposal and Inspektor host self-repair using happy-dom. Explicit ShadowRoot feature subscriptions and native Safari integration are separate follow-ups.

## Working log

- 2026-12-02: RFC created on a fresh branch from main. Recovery PR #160 was subsequently merged by the maintainer. PR #161 is synchronized with main and builds on those fixes.
