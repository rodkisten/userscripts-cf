import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL UserMedia; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "UserMedia",
  "iTSlWbsmD00dAE7Sk9xvIw/UserMedia",
  (input: { userId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    userId: input.userId,
    count: input.count ?? 40,
    includePromotedContent: false,
    withClientEventToken: false,
    withBirdwatchNotes: false,
    withVoice: true,
    withV2Timeline: true,
    ...input.overrides,
  }),
  { fieldToggles: { withArticlePlainText: false } },
);
