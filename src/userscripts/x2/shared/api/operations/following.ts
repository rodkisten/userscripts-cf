import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL Following; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "Following",
  "eDqlbOS46zda8jDT8dEQ_Q/Following",
  (input: { userId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    userId: input.userId,
    count: input.count ?? 20,
    includePromotedContent: false,
    ...input.overrides,
  }),
  {},
);
