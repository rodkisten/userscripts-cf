import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL UserCreatorSubscriptions; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "UserCreatorSubscriptions",
  "mdZ9ngiV6niOd2neFHNDSA/UserCreatorSubscriptions",
  (input: { userId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    userId: input.userId,
    count: input.count ?? 20,
    includePromotedContent: false,
    ...input.overrides,
  }),
  {},
);
