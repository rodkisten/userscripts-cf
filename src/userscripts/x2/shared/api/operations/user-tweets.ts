import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL UserTweets; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "UserTweets",
  "D6z-FJI2pKuwEeYYxVIGbg/UserTweets",
  (input: { userId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    userId: input.userId,
    count: input.count ?? 40,
    includePromotedContent: true,
    withQuickPromoteEligibilityTweetFields: true,
    withVoice: true,
    withV2Timeline: true,
    ...input.overrides,
  }),
  {},
);
