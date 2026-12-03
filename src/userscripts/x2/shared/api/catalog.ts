import { operations } from "./operations/index.js";

/** Compatibility shape for existing call sites; IDs belong to individual operation files. */
export const GQL_OPS = Object.fromEntries(
  Object.entries(operations).map(([name, operation]) => [name, operation.id]),
) as { [Name in keyof typeof operations]: string };

export const GQL_URL = "https://x.com/i/api/graphql";

export { ARTICLE_FIELD_TOGGLES, GQL_FEATURES, USER_PROFILE_FEATURES } from "./features.js";
