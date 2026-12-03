import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL ListMembers; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "ListMembers",
  "vgA6FHTOKJQ1rJ7iiHc0xw/ListMembers",
  (input: { listId: string; count?: number; overrides?: Record<string, unknown> }) => ({
    listId: input.listId,
    count: input.count ?? 20,
    ...input.overrides,
  }),
  {},
);
