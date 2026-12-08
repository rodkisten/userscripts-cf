import { describe, expect, it } from "vitest";
import { parseAccountLists } from "@/userscripts/x2/shared/api/account-lists.js";
import { parseMembershipLists } from "@/userscripts/x2/shared/api/operations/list-memberships.js";

function item(id: string, name: string) {
  return { item: { itemContent: { list: { id_str: id, name, member_count: 3 } } } };
}

describe("account list response", () => {
  it("keeps owned and subscribed lists despite partial errors", () => {
    const raw = {
      data: {
        viewer: {
          list_management_timeline: {
            timeline: {
              instructions: [
                { type: "TimelineTerminateTimeline", direction: "Bottom" },
                {
                  type: "TimelineAddEntries",
                  entries: [
                    { entryId: "list-to-follow-module-1", content: { items: [item("1", "Recommended")] } },
                    {
                      entryId: "owned-subscribed-list-module-2",
                      content: { items: [item("2", "Owned"), item("2", "Owned"), item("3", "Subscribed")] },
                    },
                  ],
                },
              ],
            },
          },
        },
      },
      errors: [{ code: 214, message: "Banner unavailable" }],
    };
    expect(parseAccountLists(raw)).toEqual([
      { id: "2", name: "Owned" },
      { id: "3", name: "Subscribed" },
    ]);
  });

  it("does not interpret unrelated data as account lists", () => {
    expect(parseAccountLists({ data: { list: item("2", "Unrelated") } })).toEqual([]);
  });

  it("preserves REST and nested GraphQL membership parsing", () => {
    const list = { id_str: "2", name: "Membership", member_count: 3 };
    expect(parseMembershipLists([list])).toEqual([{ id: "2", name: "Membership" }]);
    expect(parseMembershipLists({ data: { list } })).toEqual([{ id: "2", name: "Membership" }]);
  });
});
