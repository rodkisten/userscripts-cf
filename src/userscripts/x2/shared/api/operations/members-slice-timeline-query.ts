import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL membersSliceTimeline_Query; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "membersSliceTimeline_Query",
  "woAp_YdzAdqnWDrqLTNpAw/membersSliceTimeline_Query",
  (input: { communityId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    communityId: input.communityId,
    count: input.count ?? 20,
    includePromotedContent: false,
    ...input.overrides,
  }),
  {},
);
