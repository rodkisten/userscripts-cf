import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL ListLatestTweetsTimeline; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "ListLatestTweetsTimeline",
  "UMc_lPEeKz_WiKSY8ZT7yw/ListLatestTweetsTimeline",
  (input: { listId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    listId: input.listId,
    count: input.count ?? 20,
    ...input.overrides,
  }),
  { fieldToggles: { withArticleRichContentState: false } },
);
