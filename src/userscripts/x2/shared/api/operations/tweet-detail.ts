import { defineOperation } from "@/userscripts/x2/shared/api/types.js";
import { ARTICLE_FIELD_TOGGLES } from "@/userscripts/x2/shared/api/features.js";

/** X GraphQL TweetDetail; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "TweetDetail",
  "dQDdKtt882nl-Km98FJGSQ/TweetDetail",
  (input: { focalTweetId: string; referrer?: string; overrides?: Record<string, unknown> }) => ({
    focalTweetId: input.focalTweetId,
    ...(input.referrer ? { referrer: input.referrer } : {}),
    with_rux_injections: true,
    includePromotedContent: true,
    withCommunity: true,
    withQuickPromoteEligibilityTweetFields: true,
    withBirdwatchNotes: true,
    withVoice: true,
    withV2Timeline: true,
    ...input.overrides,
  }),
  { fieldToggles: ARTICLE_FIELD_TOGGLES },
);
