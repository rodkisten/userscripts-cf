# Broto: mandatory feature architecture

Audited against d43ef83a47c9cdf7c0285bd7dde9eb4613abb9c5. Read this before implementing any userscript. AGENTS.md, testing policy and lifecycle guide remain mandatory.

## Existing contracts, not invented APIs

- src/core/runtime.ts: ctx.http.request, ctx.query.client (optional runtime-wide TanStack QueryClient), ctx.query.createAsyncOptions, ctx.interceptRequest/Response, ctx.storage, ctx.db, ctx.state, ctx.events, ctx.signal, ctx.onDispose.
- src/runtime/broto/sdk.ts: defineScript, setup({ctx,ui,watch,log}), managed mounts.
- src/core/runtime-context-react.tsx: React useRuntime(namespace) subscribes to the owner-scoped Broto store; imperative adapter uses captured owner.
- src/runtime/broto/store.ts: store options name, middleware, devtools; patch/draft/set/select/subscribe. Automatic persistence is not established by this contract.
- src/runtime/vendor/storage.ts: RodStorage adapters IndexedDB, GM, localStorage, memory; schema migrations, TTL, sync, locks, atomic updates. ctx.storage is namespaced async storage with bridge compatibility; ctx.db uses IndexedDB without fallback.
- ctx.fetch is not established in the audited base context. Inspect actual adapters before assuming it exists. Do not introduce a feature-local substitute.

## Decision rules

1. API first. Use authenticated supported page APIs for remote entities; DOM only on explicit API failure or when no API exists. Never treat an empty successful response as failure. Label partial fallback and do not overwrite authoritative data.
2. Use shared HTTP transport and shared interceptors. No feature-local fetch/XHR monkey patches, custom HTTP caches or event buses. Never log credentials, cookies, bearer tokens or CSRF. Full-body local inspection requires a shared redaction and retention policy; do not send bodies to remote diagnostics.
3. Remote state belongs to ctx.query.client. Namespace keys by script, account, operation and parameters; never put secrets in keys. Use fetchQuery/observers and infinite queries where supported. Invalidate affected keys after confirmed mutations. Avoid retries on ambiguous writes. Combine query cancellation with script disposal. Do not copy query data/loading/error into a feature store.
4. useState for component-local ephemeral interactions. Owner-scoped Broto Store for shared UI/workflow state. Derive counts and filtered lists instead of storing duplicates. Use existing React runtime subscription adapter, not a second listener registry.
5. Persist only durable settings, presets and journals via ctx.storage or ctx.db. Inspect existing storage adapter before writing persistence glue. Do not assume memory fallback is durable. Never persist credentials or entire remote cache by default. For mutation journals use write-ahead records, account scope, conservative recovery and no automatic replay.
6. Use ctx.dom, ctx.events, ctx.listen, ctx.signal, ctx.onDispose and managed React mounts. No module-global active context. Keep business rules and operation definitions separate from transport and presentation.
7. Before adding a helper, locate its existing equivalent and inspect actual call sites. If absent, document gap and extend shared runtime with AST review and allowed runtime/utility tests. Never silently create another infrastructure layer.

## X2 migration backlog

- Replace custom inspectHttp producer with shared interception after coordination; do not change Dock in this PR without explicit authorization.
- Move list/profile/member remote reads to shared query service, with account isolation, cancellation and invalidation.
- Remove duplicated list cache and manual loading/error state; keep DOM fallback explicitly partial.
- Replace custom store subscription bridge with owner-scoped React adapter.
- Audit journal durability, cross-tab concurrency and recovery before declaring safe.
- Validate API authentication and real list names in Safari; fix native theme and duplicate entry points.
- Follow testing policy: runtime/utility tests only, typecheck/build mandatory, manual Safari smoke test.

## X2 shared SDK

Read [x2-sdk.md](x2-sdk.md) before implementing X2 features. Extend the existing operation registry and shared query policy; do not create feature-local infrastructure.

## Review gate

Every PR must explain which existing capabilities were reused, any gap requiring shared runtime changes, state ownership, persistence, cancellation, API fallback, and verified checks. No completion claims without evidence. Update WORKBOARD and feature worklog. Runtime contract changes require Rod AST synchronization gate in AGENTS.md.
