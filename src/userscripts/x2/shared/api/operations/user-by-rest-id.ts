import { defineOperation } from "../types.js";
import { USER_PROFILE_FEATURES } from "../features.js";

/** X GraphQL UserByRestId; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "UserByRestId",
  "mxaYWwt52eAb6OAzYHMVzg/UserByRestId",
  (input: { userId: string; overrides?: Record<string, unknown> }) => ({
    userId: input.userId,
    withSafetyModeUserFields: true,
    ...input.overrides,
  }),
  { features: USER_PROFILE_FEATURES },
);
