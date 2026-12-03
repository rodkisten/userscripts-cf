import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL GenericTimelineById; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "GenericTimelineById",
  "UToImY30uYcerTaw8gu21w/GenericTimelineById",
  (input: { timelineId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    timelineId: input.timelineId,
    count: input.count ?? 20,
    withQuickPromoteEligibilityTweetFields: true,
    ...input.overrides,
  }),
  {},
);
