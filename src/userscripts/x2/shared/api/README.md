# X2 GraphQL API

The source of the operation IDs and initial variables is `src/userscripts/rodx-studio/x-queries.mjs` on main (22 entries, December 2026). X changes its private GraphQL API without notice. IDs are not guaranteed to work.

- `operations/<name>.ts`: **one X GraphQL operation per file**, with ID, typed input, variable defaults and operation-specific flags. `list-add-member.ts` separately implements the historical POST mutation (GraphQL with REST fallback).
- `operations/index.ts`: registry only; no GraphQL definitions.
- `features.ts`: global X feature switches, tweet toggles and profile flags; no operation-registry imports.
- `catalog.ts`: compatibility exports for the operation IDs and flags.
- `session.ts`, `errors.ts`, `validators.ts`: reusable session headers, error decoding, and ID validation.
- `client.ts`: Broto transport, CSRF, request handling, cursor pagination, deduplicated item streaming.
- `pagination.ts`: bounded GraphQL response traversal and cursor extraction.
- `normalize.ts`: conservative user/tweet/trend projections; retain `raw` for future parser improvements.
- `discovery.ts`: parse _supplied_ X bundle text to refresh known operation IDs without executing it. Call `api.refreshFromCurrentPage()` to fetch the trusted X main bundle through GM transport (`abs.twimg.com` is allowed in X2 metadata). Refresh is opt-in, never performed at startup.

## Example

```ts
import { createXApi } from "@/userscripts/x2/shared/api/client.js";
import { operations } from "@/userscripts/x2/shared/api/operations/index.js";

const api = createXApi(ctx.http, ctx.signal);
for await (const tweet of api.items(operations.ListLatestTweetsTimeline, { listId: "123456" }, "tweet", {
  limit: 100,
})) {
  console.log(tweet.id, tweet.text);
}
```

## Boundaries

Features may import shared API; shared API cannot import features or other userscripts. X2 does not load the RodX Studio accounts pool or QueueClient, and the Dock is untouched. Avoid storing cookies, CSRF, bearer tokens, or unredacted responses in logs.

## Limitations

This is a browser-native transport with initial response normalization, not a 1:1 copy of the original RodX models and account-pool queue. The old model parser file is not present at that original import path on main. Discover IDs explicitly from trusted X application bundles, then validate live responses and rate limiting. No live API calls occur in unit tests.
