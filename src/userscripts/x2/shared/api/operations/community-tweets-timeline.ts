import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL CommunityTweetsTimeline; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "CommunityTweetsTimeline",
  "bKYFeT4aNUQDMHx4gyXIoQ/CommunityTweetsTimeline",
  (input: { communityId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    communityId: input.communityId,
    count: input.count ?? 40,
    displayLocation: "Community",
    rankingMode: "Relevance",
    withCommunity: true,
    includePromotedContent: false,
    withQuickPromoteEligibilityTweetFields: true,
    withVoice: true,
    withV2Timeline: true,
    ...input.overrides,
  }),
  {},
);
