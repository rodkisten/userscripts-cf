import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { postAddMember } from "@/userscripts/x2/shared/api/operations/list-add-member.js";

beforeEach(() => {
  vi.stubGlobal("location", { origin: "https://x.com" });
  vi.stubGlobal("document", { cookie: "ct0=test" });
});
afterEach(() => vi.unstubAllGlobals());

const fakeResponse = (value: unknown, ok = true) =>
  ({
    ok,
    status: ok ? 200 : 403,
    json: async () => value,
  }) as Response;

describe("ListAddMember operation", () => {
  it("rejects invalid identifiers without attempting HTTP", async () => {
    const request = vi.fn(async () => fakeResponse({ data: {} }));
    await expect(
      postAddMember({ request }, "not-id", "valid", new AbortController().signal),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
  it("uses native REST when only the handle is known", async () => {
    const request = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) =>
      fakeResponse({ id: "123" }),
    );
    await postAddMember({ request }, "123", "rod", new AbortController().signal);
    expect(String(request.mock.calls[0][0])).toContain("/lists/members/create.json");
    expect(request.mock.calls[0][1]?.method).toBe("POST");
  });
  it("uses GraphQL when a numeric user ID is available", async () => {
    const request = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) =>
      fakeResponse({ data: { list: { id_str: "123" } } }),
    );
    await postAddMember({ request }, "123", "rod", new AbortController().signal, "456");
    expect(String(request.mock.calls[0][0])).toContain("/ListAddMember");
    expect(request.mock.calls[0][1]?.body).toContain('"userId":"456"');
  });
  it("accepts matching list with ancillary banner error", async () => {
    const request = vi.fn(async () => fakeResponse({ data: { list: { id_str: "123", is_member: false } }, errors: [{ code: 214, message: "Banner unavailable", path: ["list", "default_banner_media_results", "result"] }] }));
    await expect(postAddMember({ request }, "123", "rod", new AbortController().signal, "456")).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("rejects unrelated list and mutation errors without retry", async () => {
    const request = vi.fn(async () => fakeResponse({ data: { list: { id_str: "999" } } }));
    await expect(postAddMember({ request }, "123", "rod", new AbortController().signal, "456")).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("never claims a successful mutation without confirmation", async () => {
    const request = vi.fn(async () => fakeResponse(null));
    await expect(postAddMember({ request }, "123", "rod", new AbortController().signal)).rejects.toThrow(
      "não confirmou",
    );
  });
});
