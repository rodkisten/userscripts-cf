# X2 Lists — living migration worklog

## 2026-12-03 — fixture integrity and Safari repair PR #170

The five checked-in X DOM fixtures are each truncated near 500 KB in stylesheet content and contain no `<body>`. This was verified by GitHub Actions run 47235739475. They cannot be used as authoritative selectors until recaptured. Inspektor's semantic serializer now removes scripts/styles before size limiting, retaining navigation/test IDs and indicating partial snapshots. The migration includes a native scrolling bottom sheet, X-driven light/dim/dark colors, route `/:user/lists` resolved from the existing account selector, compact navigation and collapsed write quota. The runtime's shared HTTP transport honors GM-first with read-only native fallback (no ambiguous mutation retry), and X2 no longer forces fetch for account or membership reads. No live Safari interaction or authenticated API success confirmed. Existing missing ListsManagementPageTimeline ID still needs verified request/response evidence; do not invent operation IDs or mark list capture as complete. CI typecheck passed in prior run, scoped lint and latest build still require verification.

## 2026-12-03 — baseline and first block

Stacked on PR #166 (19e29dbe10bf93cf0b623a2cda7dcabaf8fcffd4). Preserve Broto and one operation per file. Do not remove legacy features before verified parity.

| Legacy file       | Scope                                     | Status                                      |
| ----------------- | ----------------------------------------- | ------------------------------------------- |
| access.tsx        | Entry points and media search             | Partial: native links, media/repost filters |
| client.js         | Initialization and service contract       | Pending                                     |
| dom-capture.tsx   | List/member discovery and scanning        | Partial: list discovery                     |
| graphql.ts        | Reads and metadata                        | Pending                                     |
| import-export.js  | CSV/JSON backup and restore               | TODO: explicitly deferred                   |
| name-discovery.js | Name repair                               | Pending                                     |
| profile.tsx       | Profile integration                       | Partial                                     |
| queue.tsx         | Writes, deduplication, lease, rate limits | Pending                                     |
| quick-picker.tsx  | Searchable picker, follow/repost options  | Partial                                     |
| render.tsx        | Management, settings, presets             | Pending                                     |
| timeline.tsx      | Timeline and media filters                | Partial: native search                      |
| view.tsx          | Accessible native shell                   | Initial palette only                        |

## Timeline and member cards

Shared display projection and list cards render author identity, long tweet text, avatars, photos and MP4 variants with explicit playback controls. Media URLs are restricted to HTTPS X CDN hosts. Search includes author names and text. CSV includes available member names. Live Safari verification and complete legacy card parity remain pending.

## Queue and profile picker

Queue can pause between requests and resume in the same live session; cancellation still aborts pending waits. Account checks precede journal creation, identity resolution and each mutation. Picker exposes native profile and memberships links. API memberships, persisted resume after reload and rate limits remain pending; no uncertain mutation is replayed automatically.

## Profile memberships

Profile strip replaces the previous profile trigger. GraphQL ListMemberships is discovered from the trusted bundle, with legacy REST memberships fallback and native memberships link. Account-scoped TanStack query, bounded pagination, deduplication, partial result labels and mutation invalidation. Live API and Safari validation pending.

## Membership picker

Searchable profile memberships dialog and known-positive membership indicators in the picker. Known memberships are excluded from add requests; absence is not proof of non-membership. Shared account/profile query keys and raw bootstrap transport. Live validation pending.

## Social actions and ranking

Explicitly confirmed REST removal, follow and disable-reposts actions use inspected transport, account guards and shared mutation lease. No automatic retry. Ranking weights usage by recency with a 14-day half-life. Social actions are standalone, not yet journaled or chained with batch additions; live endpoint validation pending.

## Native batch friendship actions

Explicit opt-in follow and disable-reposts options run once after all list additions succeed, in that order, under the existing mutation lease and account guards. Pause/cancel applies between actions. Confirmed additions contribute to list ranking. Friendship operations use native REST endpoints from legacy; no automatic retry or DOM click. Social action journal and live verification remain pending.

## Social journal and planned discovery

Native standalone and batch social writes now record action type and write-ahead status in the account journal. Historical add entries remain readable. Dedicated X2 discovery Worker is planned in [RFC](rfc-x2-discovery-worker.md); no Worker provisioned in this PR. Rate limits and live verification remain pending.

## Native write budget

Legacy local limits (10 writes/hour, 40/day) now apply to all list and friendship mutations through account-scoped persisted attempt reservations. Native HTTP 429 honors Retry-After and x-rate-limit-reset, with a minimum one-minute cooldown. No automatic retries. Reservations are conservative and may count an unsent attempt. Cross-tab exclusivity depends on Web Locks; live verification pending.

## Write budget visibility

The picker shows the account-scoped persisted write budget for the rolling hour/day windows, available reservations, actual cooldown and next release times, plus live queue/paused/progress states. The display reads the single existing budget service; no duplicate storage or polling. Manual refresh and refresh after mutations. Figures count local attempt reservations, not official X quotas. CI and Safari verification pending.

## Deferred TODO — backup and restore

- [ ] Implement CSV/JSON backup, import and restore, including preview, validation and deduplication before writes.
- [ ] Preserve legacy backup compatibility and account-scoped preferences.

Deferred at the user's request; do not implement in the current Lists migration block. Existing loaded-member CSV export remains available. Track this exception separately from active functional parity work.

## Acceptance gates

- Visual parity with X light, Dim and Lights Out on iPhone Safari and desktop; actual screenshots required.
- Every X2 HTTP request must produce a local Dock event with full request and response bodies, including failures; redact session credentials, never upload or persist bodies. Coordinate consumer changes with parallel Dock PR.
- No legacy imports, one operation per file, explicit confirmation for writes, preserve legacy storage until import.
- Update this worklog every migration block with tests, remaining gaps and verification.

## Second block — member browsing

Read-only ListMembers integration with incremental results, native profile links, loading/error states and native members-page fallback. Bounded preview (100 members, 10 pages); not a complete export or authoritative count. No mutations or legacy storage changes. HTTP Dock integration remains pending; no live API or CI verification yet.

## Third block — local HTTP event producer

X2 panel transport emits `rod-http:exchange` request/response/error events with correlated IDs, headers, duration and complete text bodies (credential fields masked). Response clones preserve the original consumer stream. No persistence or remote forwarding is implemented. Dock consumer integration remains pending; binary and non-string request bodies are not captured. CI and live verification pending.

## Fourth block — profile resolution

Quick picker resolves the selected handle through UserByScreenName before ListAddMember. Requires matching returned handle and numeric ID; fails closed on mismatch, no automatic mutation retry. Removed manual numeric ID input. Dock consumer and live validation remain pending.

## Fifth block — multi-list quick picker

Explicit selection of individual or all visible lists, clear selection, sequential writes with one identity lookup per batch, deduplicated IDs and progress. Stop on first failure; confirmed items are removed from selection, unconfirmed items remain. No automatic retry, persistent queue, cross-tab lease or rate-limit recovery yet. CI/live verification pending.

## Sixth block — queue service

Extracted sequential queue, cancellation linked to runtime lifetime, bounded in-memory history (100 entries), uncertain mutation outcomes explicitly marked for manual verification. Added deduplication and cancellation unit tests. Stops on any HTTP failure including rate limits; no automatic retries, persistent storage or cross-tab lease. CI pending.

## Seventh block — cross-tab coordination and rate limits

Use an origin-wide exclusive Web Lock for the complete mutation batch, when supported. A competing tab is rejected immediately rather than silently queued. Browsers without Web Locks retain the existing single-panel guard only. HTTP 429 stops the batch and surfaces Retry-After or reset headers if available; no automatic replay of uncertain writes. Persistent journal and recovery UI remain pending. CI/live verification pending.

## Eighth block — persistent queue journal and reload review

Journal persists bounded per-list entries through runtime storage; writes are blocked until journal hydration finishes. On reload, pending and in-flight records become **uncertain**, never auto-replayed. Resolved history can be cleared without removing uncertain operations. UI links uncertain items to native X members pages for manual review. A pre-write journal update is awaited before each mutation, and confirmed status is awaited after the X response. Added unit tests for restart, deduplication and preservation of unresolved operations. CI pending; previous style check failed.

## Ninth block — API-first account lists

Fetch current X client metadata and authenticated ListsManagementPageTimeline before DOM fallback. Session bearer remains in memory; bootstrap bundle is excluded from full-body inspection to avoid credential disclosure. Surface API errors and allow explicit refresh. Live Safari validation and operation compatibility remain pending. Dock unchanged.

## Tenth block — QueryClient and owner-scoped Broto state

Account lists now use the runtime-owned `ctx.query.client` and a `QueryObserver` (not an X2 fetch/cache/loading/error store). The existing X2 HTTP transport remains `ctx.http`, wrapped by the previous local-only inspector until the shared interception contract is migrated in coordination with the Dock. The fallback is transient DOM data only after a failed remote query; it cannot overwrite a successful empty API response. No stale list snapshot is rehydrated from RodStorage. The owner-scoped Broto runtime store contains presentation and workflow flags only, with the existing React `useRuntime("x2")` subscription rather than X2's duplicate listener registry. Remote list queries are cancelled and evicted on script disposal. Journal persistence and mutation confirmation semantics remain unchanged. Implementation committed; typecheck/build/CI and Safari verification pending.

## Eleventh block — shared GraphQL bootstrap

Deduplicated the trusted X main-bundle discovery path and metadata extraction. Account list reads and the generic GraphQL client now reuse shared bootstrap and discovered operation IDs. List cursor parsing reuses shared pagination. No Dock edits. Account identity isolation, runtime checks and live Safari validation remain pending.

## Twelfth block — parser and validation repair

Disambiguate the generic query options factory from JSX and select JSX parsing by file extension. Parser failures now identify the source filename. Update the trusted bundle test fixture to include synthetic client metadata required by the shared bootstrap. CI verification pending.

## Lists parity: paginated browsing

Members and embedded list timeline now consume typed infinite observers, deduplicate loaded entities and provide local filters and explicit next-page controls. Legacy member state removed. Full media cards, automatic pagination, presets, import/export and profile membership remain pending. CI and live X validation required.

## Presets, usage and CSV

- Added account-scoped list preferences using Broto storage, explicit filter preset save/restore and ranking by confirmed UI usage count/recency.
- Added quoted, BOM-prefixed CSV export utility and a members-view download button for already loaded member records, explicitly marked partial until all pages have been loaded. Optional auto-pagination uses IntersectionObserver with TanStack infinite queries and existing cancellation. No automatic network crawling is enabled by default.
- No legacy data is migrated silently, no secrets are persisted. Live Safari and pipeline checks remain mandatory.

## First block

Native list links and media/repost search filters implemented. Initial X-inspired palette, not pixel parity; Dim theme and actual native theme detection pending. HTTP diagnostics pending. Tests and live verification pending.


## Native GraphQL inspector

The Dock Network tab now includes a bounded metadata-only GraphQL inspector fed by the X2 page observer. No session credentials or parameter values are exported. Native realm availability and clipboard behavior require Safari verification. VPS typecheck and test passed for 26e35970a994f3bd5fc0b888d5257105cde63327. Observed-contract preference and detailed sanitized payload capture remain pending.
