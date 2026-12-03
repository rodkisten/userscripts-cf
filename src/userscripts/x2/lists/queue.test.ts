import { describe, it, expect, vi } from "vitest";
import { runListQueue } from "@/userscripts/x2/lists/queue.js";
import { resolveUserId, postAddMember } from "@/userscripts/x2/lists/api.js";
vi.mock("./api.js", () => ({
  HANDLE: /^[a-z]+$/,
  LIST_ID: /^\d+$/,
  resolveUserId: vi.fn(async () => "42"),
  postAddMember: vi.fn(async () => {}),
}));
describe("list queue", () => {
  it("resolves once and deduplicates writes", async () => {
    vi.clearAllMocks();
    const entry = vi.fn();
    expect(
      await runListQueue(
        { request: vi.fn() },
        "rod",
        ["1", "1", "2"],
        new AbortController().signal,
        entry,
        vi.fn(),
      ),
    ).toBe(2);
    expect(resolveUserId).toHaveBeenCalledTimes(1);
    expect(postAddMember).toHaveBeenCalledTimes(2);
  });
  it("stops before any write when cancelled", async () => {
    vi.clearAllMocks();
    const controller = new AbortController();
    controller.abort();
    await expect(
      runListQueue({ request: vi.fn() }, "rod", ["1"], controller.signal, vi.fn(), vi.fn()),
    ).rejects.toThrow();
    expect(postAddMember).not.toHaveBeenCalled();
  });
});
