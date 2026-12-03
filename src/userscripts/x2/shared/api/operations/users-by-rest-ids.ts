import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL UsersByRestIds; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "UsersByRestIds",
  "ubfbnAM4qTlMTOYleYhXSg/UsersByRestIds",
  (input: { userIds: string[]; overrides?: Record<string, unknown> }) => ({
    userIds: input.userIds,
    ...input.overrides,
  }),
  {
    features: {
      profile_label_improvements_pcf_label_in_post_enabled: true,
      responsive_web_profile_redirect_enabled: true,
      rweb_tipjar_consumption_enabled: false,
      verified_phone_label_enabled: false,
      responsive_web_graphql_timeline_navigation_enabled: true,
    },
  },
);
