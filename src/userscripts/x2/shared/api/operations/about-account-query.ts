import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL AboutAccountQuery; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "AboutAccountQuery",
  "TzOG2twZEfhr9KmClvVVqA/AboutAccountQuery",
  (input: { screenName: string; overrides?: Record<string, unknown> }) => ({
    screenName: input.screenName,
    ...input.overrides,
  }),
  { features: { responsive_web_graphql_timeline_navigation_enabled: true } },
);
