# X2 shared SDK boundaries

Broto owns transport, QueryClient, store, storage and lifecycle. X2 shared modules own X-specific operation definitions, session discovery, normalization, cursor pagination and query policy. Features own UI and business rules.

## Implemented foundation

- shared/api/client.ts and operations/: existing GraphQL operation registry and pagination. Extend these instead of creating another client.
- shared/query/client.ts: runtime-owned query observer, fetch and invalidation; per-instance cache partition and lifecycle cancellation. No secrets in keys.
- shared/query/react.ts: stable React subscription to a TanStack observer.
- lists/: first consumer; account lists and member preview use shared query policy. Confirmed writes invalidate affected reads.

## Shared bootstrap implementation

- `shared/api/bootstrap.ts` performs a single-flight trusted main-bundle read, extracts public client bearer and recognized GraphQL IDs without evaluating the bundle, and provides feature flags for account lists. The authenticated transport remains `ctx.http`.
- `shared/api/account-lists.ts` and `shared/api/client.ts` now consume that one discovery path. `ListsManagementPageTimeline` is recognized as a read-only discovered operation even though it does not yet have a static operation definition.
- The source bundle and bearer are not logged, persisted or emitted into full-body HTTP diagnostics. Account identity and authenticated query cache isolation remain a subsequent security gate.

## Shared operation and mutation adapters

- `createOperationQueries` binds typed registry inputs to the existing Broto query factory and authenticated transport. Infinite observers reuse cursor extraction and entity normalization; repeated cursors stop pagination.
- `withMutationLease` and `guardedMutation` are shared coordination primitives. Lists consumes them and partitions its journal by account. Legacy unscoped journal is retained but not imported automatically because ownership is unknown.
- Journal hydration is moved out of render. Full member observer migration and native Timeline/Search/Tweets/Relay interfaces remain separate work.

## Required next steps

- Query keys now include a numeric twid account hint; reads check identity before and after transport. Lists reloads on detected account change to discard old UI. Verify Safari cookie availability and replace reload with runtime-managed remount when supported. This is not server-verified identity. Journal and mutation isolation remain pending.
- Expose typed operation-to-query and infinite-query adapters using existing registry, not another transport.
- Replace manual member UI loading/data with observer results; move DOM fallback subscriptions to Broto store.
- Consolidate bundle discovery and session bootstrap; one X client per owner.
- Generalize mutation journal only after reviewing durability, account isolation and ambiguous-write recovery.
- Extract native X theme and navigation primitives. Keep Dock unchanged.
- Add Timeline, Search, Tweets and Relay only after validating shared contracts.

Feature modules must not instantiate QueryClient, duplicate HTTP transport, persist remote query results or invent authentication mechanisms. See broto-guidelines.md. No new dependencies.
