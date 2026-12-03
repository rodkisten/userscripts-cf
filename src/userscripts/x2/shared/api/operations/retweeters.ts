import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL Retweeters; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "Retweeters",
  "VzgCyBwfqzAvPjK2E4U2vA/Retweeters",
  (input: { tweetId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    tweetId: input.tweetId,
    count: input.count ?? 20,
    includePromotedContent: true,
    ...input.overrides,
  }),
  {},
);
