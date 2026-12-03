import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL Followers; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "Followers",
  "Xe3y9_ndZ9-RtWz8zd_wpg/Followers",
  (input: { userId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    userId: input.userId,
    count: input.count ?? 20,
    includePromotedContent: false,
    ...input.overrides,
  }),
  {},
);
