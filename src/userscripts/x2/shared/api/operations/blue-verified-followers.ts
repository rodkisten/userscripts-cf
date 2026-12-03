import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL BlueVerifiedFollowers; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "BlueVerifiedFollowers",
  "HP_mH6gi0qyrYpnRxVovew/BlueVerifiedFollowers",
  (input: { userId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    userId: input.userId,
    count: input.count ?? 20,
    includePromotedContent: false,
    ...input.overrides,
  }),
  { features: { responsive_web_twitter_article_notes_tab_enabled: true } },
);
