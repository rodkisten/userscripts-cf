import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { buildQueryUrl, createXApi, queryX } from "@/userscripts/x2/shared/api/client.js";
import { operations } from "@/userscripts/x2/shared/api/operations/index.js";
import { discoverOperationIds } from "@/userscripts/x2/shared/api/discovery.js";
import { extractEntries, findCursor } from "@/userscripts/x2/shared/api/pagination.js";
import { normalizeEntries } from "@/userscripts/x2/shared/api/normalize.js";

beforeEach(() => {
  vi.stubGlobal("location", { origin: "https://x.com" });
  vi.stubGlobal("document", { cookie: "ct0=abc123" });
});
afterEach(() => vi.unstubAllGlobals());

function response(data: unknown) {
  return { ok: true, status: 200, json: async () => data } as Response;
}

describe("X2 GraphQL service", () => {
  it("provides a separate definition for all 22 legacy operations", () => {
    expect(Object.keys(operations)).toHaveLength(22);
    expect(operations.ListMembers.variables({ listId: "123" })).toMatchObject({ listId: "123", count: 20 });
    expect(operations.UserByScreenName.variables({ screen_name: "rod" })).toMatchObject({
      screen_name: "rod",
    });
    expect(operations.SearchTimeline.variables({ rawQuery: "hello" }).product).toBe("Latest");
  });
  it("constructs the operation URL, feature flags and field toggles", () => {
    const url = buildQueryUrl(
      "ListMembers",
      { listId: "123" },
      { flag: true },
      { withArticleRichContentState: false },
      "https://x.com",
    );
    expect(url.pathname).toMatch(/\/ListMembers$/);
    expect(JSON.parse(url.searchParams.get("variables") || "{}")).toEqual({ listId: "123" });
    expect(JSON.parse(url.searchParams.get("features") || "{}").flag).toBe(true);
    expect(JSON.parse(url.searchParams.get("fieldToggles") || "{}")).toEqual({
      withArticleRichContentState: false,
    });
    expect(() => buildQueryUrl("ListMembers", {}, {}, undefined, "https://x.com", "../../bad")).toThrow();
  });
  it("uses Broto transport, session CSRF and the AbortSignal", async () => {
    const signal = new AbortController().signal;
    const request = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) =>
      response({ data: { id: 1 } }),
    );
    const result = await queryX({ request }, "ListMembers", { listId: "123" }, signal);
    expect(result).toEqual({ data: { id: 1 } });
    expect(request.mock.calls[0][0]).toBeInstanceOf(URL);
    expect(request.mock.calls[0][1]).toMatchObject({ signal, method: "GET" });
    expect((request.mock.calls[0][1]?.headers as Record<string, string>)["x-csrf-token"]).toBe("abc123");
  });
  it("rejects GraphQL errors and missing CSRF tokens", async () => {
    const signal = new AbortController().signal;
    const request = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) =>
      response({ errors: [{ message: "denied" }] }),
    );
    await expect(queryX({ request }, "ListMembers", {}, signal)).rejects.toThrow("denied");
    vi.stubGlobal("document", { cookie: "" });
    await expect(queryX({ request }, "ListMembers", {}, signal)).rejects.toThrow("CSRF");
  });
  it("extracts bottom cursors and ignores cursor entries", () => {
    const raw = {
      timeline: {
        entries: [{ entryId: "cursor-bottom" }, { entryId: "tweet-1" }],
        cursor: { cursorType: "Bottom", value: "next" },
      },
    };
    expect(extractEntries(raw)).toHaveLength(1);
    expect(findCursor(raw)).toBe("next");
  });
  it("deduplicates normalized tweets and preserves raw data", () => {
    const tweet = { __typename: "Tweet", rest_id: "1", legacy: { full_text: "hi" } };
    const entries = [
      { content: { itemContent: { tweet_results: { result: tweet } } } },
      { content: { itemContent: { tweet_results: { result: tweet } } } },
    ];
    expect(normalizeEntries(entries, "tweet")).toMatchObject([{ id: "1", kind: "tweet", text: "hi" }]);
  });
  it("stops cursor loops and deduplicates cross-page entities", async () => {
    const tweet = { __typename: "Tweet", rest_id: "1", legacy: { full_text: "hello" } };
    const request = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) =>
      response({
        timeline: {
          entries: [{ content: { itemContent: { tweet_results: { result: tweet } } } }],
          cursor: { cursorType: "Bottom", value: "repeat" },
        },
      }),
    );
    const api = createXApi({ request }, new AbortController().signal);
    const items = [];
    for await (const item of api.items(operations.ListLatestTweetsTimeline, { listId: "123" }, "tweet")) {
      items.push(item);
    }
    expect(items).toHaveLength(1);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("refreshes IDs from the trusted X main bundle using GM transport", async () => {
    vi.stubGlobal("document", {
      cookie: "ct0=abc123",
      scripts: [
        { src: "https://evil.example/responsive-web/main.bad.js" },
        { src: "https://abs.twimg.com/responsive-web/client-web/main.abc123.js" },
      ],
    });
    const request = vi.fn(
      async (_url: RequestInfo | URL, _options?: RequestInit) =>
        new Response('queryId:"abcdefgh123",operationName:"ListMembers";' + "AAAA" + "x".repeat(80), {
          status: 200,
        }),
    );
    const api = createXApi({ request }, new AbortController().signal);
    expect(await api.refreshFromCurrentPage()).toEqual({ ListMembers: "abcdefgh123" });
    expect(request).toHaveBeenCalledTimes(1);
    expect(String(request.mock.calls[0][0])).toContain("https://abs.twimg.com/");
    expect(request.mock.calls[0][1]).toMatchObject({ method: "GET", transport: "gm" });
  });

  it("discovers only approved operation IDs from bundle source", () => {
    const parsed = discoverOperationIds(
      'queryId:"abcdefgh123",operationName:"ListMembers",queryId:"abcdefgh999",operationName:"Unknown"',
    );
    expect(parsed).toEqual({ ListMembers: "abcdefgh123" });
  });
});
