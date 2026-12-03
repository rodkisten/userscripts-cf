import { defineOperation } from "@/userscripts/x2/shared/api/types.js";

/** X GraphQL SearchTimeline; operation ID sourced from the RodX catalog on main. */
export const operation = defineOperation(
  "SearchTimeline",
  "vLHjqbDv7TPFMBkIIO1nOA/SearchTimeline",
  (input: {
    rawQuery: string;
    count?: number;
    product?: "Latest" | "Top" | "People";
    querySource?: string;
    overrides?: Record<string, unknown>;
  }) => ({
    rawQuery: input.rawQuery,
    count: input.count ?? 20,
    product: input.product ?? "Latest",
    querySource: input.querySource ?? "typed_query",
    ...input.overrides,
  }),
  { fieldToggles: { withArticleRichContentState: false } },
);
