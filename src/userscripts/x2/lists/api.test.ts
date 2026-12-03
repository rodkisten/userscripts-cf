import { describe, expect, it } from "vitest";
import { listFromHref, profileFromPath, searchHref } from "@/userscripts/x2/lists/api.js";

describe("X2 URL discovery", () => {
  it("reads native list IDs without accepting a foreign origin", () => {
    expect(listFromHref("/i/lists/123", "https://x.com")).toBe("123");
    expect(listFromHref("/rod/lists/123", "https://x.com")).toBe("123");
    expect(listFromHref("https://example.com/i/lists/123", "https://x.com")).toBeNull();
    expect(listFromHref("/i/lists/not-id", "https://x.com")).toBeNull();
  });
  it("recognizes profiles but not reserved X paths", () => {
    expect(profileFromPath("/some_user/media")).toBe("some_user");
    expect(profileFromPath("/home")).toBeNull();
    expect(profileFromPath("/i/lists")).toBeNull();
  });
  it("creates the native live search query for a list", () => {
    expect(new URL(searchHref("123"), "https://x.com").searchParams.get("q")).toBe("list:123");
    expect(() => searchHref("not-a-list")).toThrow();
  });
});
