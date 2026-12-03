import { describe, expect, it } from "vitest";
import { accountId, createAccountScope } from "@/userscripts/x2/shared/api/account-scope.js";

describe("X2 account boundary", () => {
  it("accepts only numeric account hints", () => {
    expect(accountId("other=x; twid=u%3D123")).toBe("123");
    expect(accountId("twid=u%3Dabc")).toBeNull();
    expect(accountId("twid=%ZZ")).toBeNull();
    expect(accountId("")).toBeNull();
  });
  it("rejects changed or unknown identities", () => {
    let id: string | null = "123";
    const scope = createAccountScope(() => id);
    expect(scope.changed()).toBe(false);
    expect(() => scope.assert()).not.toThrow();
    id = "456";
    expect(scope.changed()).toBe(true);
    expect(() => scope.assert()).toThrow();
    expect(() => createAccountScope(() => null).assert()).toThrow();
  });
});
