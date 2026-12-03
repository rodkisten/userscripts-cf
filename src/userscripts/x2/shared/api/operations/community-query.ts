import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL CommunityQuery; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "CommunityQuery",
  "-ElI1vg3dYbttVMhBhGdLw/CommunityQuery",
  (input: { communityId: string; overrides?: Record<string, unknown> }) => ({
    communityId: input.communityId,
    ...input.overrides,
  }),
  { features: { c9s_list_members_action_api_enabled: false, c9s_superc9s_indication_enabled: false } },
);
