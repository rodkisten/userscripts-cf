import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL UserTweetsAndReplies; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "UserTweetsAndReplies",
  "FmuxExUC21Xn_C2NwtX5sQ/UserTweetsAndReplies",
  (input: { userId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    userId: input.userId,
    count: input.count ?? 40,
    includePromotedContent: true,
    withCommunity: true,
    withVoice: true,
    withV2Timeline: true,
    ...input.overrides,
  }),
  {},
);
