import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL Bookmarks; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "Bookmarks",
  "fjf5b5Lu82lYMSBRhppK2g/Bookmarks",
  (input: { count?: number; overrides?: Record<string, unknown> }) => ({
    count: input.count ?? 20,
    includePromotedContent: false,
    withClientEventToken: false,
    withBirdwatchNotes: false,
    withVoice: true,
    withV2Timeline: true,
    ...input.overrides,
  }),
  { features: { graphql_timeline_v2_bookmark_timeline: true } },
);
