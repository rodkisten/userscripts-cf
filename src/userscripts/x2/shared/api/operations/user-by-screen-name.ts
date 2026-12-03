import { defineOperation } from "@/userscripts/x2/shared/api/types.js";
import { USER_PROFILE_FEATURES } from "@/userscripts/x2/shared/api/features.js";

/** X GraphQL UserByScreenName; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "UserByScreenName",
  "AMIBMjtxEEATh4z8V9GtRg/UserByScreenName",
  (input: { screen_name: string; overrides?: Record<string, unknown> }) => ({
    screen_name: input.screen_name,
    withSafetyModeUserFields: true,
    ...input.overrides,
  }),
  { features: USER_PROFILE_FEATURES },
);
