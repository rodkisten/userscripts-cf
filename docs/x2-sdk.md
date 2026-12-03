# X2 shared SDK boundaries

Broto owns transport, QueryClient, store, storage and lifecycle. X2 shared modules own X-specific operation definitions, session discovery, normalization, cursor pagination and query policy. Features own UI and business rules.

## Implemented foundation

- shared/api/client.ts and operations/: existing GraphQL operation registry and pagination. Extend these instead of creating another client.
- shared/query/client.ts: runtime-owned query observer, fetch and invalidation; per-instance cache partition and lifecycle cancellation. No secrets in keys.
- shared/query/react.ts: stable React subscription to a TanStack observer.
- lists/: first consumer; account lists and member preview use shared query policy. Confirmed writes invalidate affected reads.

## Required next steps

- Resolve stable authenticated account identity and account-switch handling. Instance partition is not a substitute for account identity.
- Expose typed operation-to-query and infinite-query adapters using existing registry, not another transport.
- Replace manual member UI loading/data with observer results; move DOM fallback subscriptions to Broto store.
- Consolidate bundle discovery and session bootstrap; one X client per owner.
- Generalize mutation journal only after reviewing durability, account isolation and ambiguous-write recovery.
- Extract native X theme and navigation primitives. Keep Dock unchanged.
- Add Timeline, Search, Tweets and Relay only after validating shared contracts.

Feature modules must not instantiate QueryClient, duplicate HTTP transport, persist remote query results or invent authentication mechanisms. See broto-guidelines.md. No new dependencies.
