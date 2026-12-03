import { describe, expect, it } from "vitest";
import { createListJournal, recoverJournal, JOURNAL_KEY } from "@/userscripts/x2/lists/journal.js";

function fixture() {
  let saved: unknown = [];
  const storage = {
    async get() {
      return saved;
    },
    async set(key: string, value: unknown) {
      expect(key).toBe(JOURNAL_KEY);
      saved = value;
    },
  };
  return { storage };
}

describe("X2 journal", () => {
  it("records a batch and preserves confirmed entries after reload", async () => {
    const { storage } = fixture();
    const journal = createListJournal(storage);
    await journal.load();
    const batch = await journal.begin("rod", ["100", "100", "200"]);
    expect(batch.entries).toHaveLength(2);
    await journal.update(batch.entries[0].key, "confirmed");
    await journal.markUnfinished(batch.batch);
    const restored = createListJournal(storage);
    expect((await restored.load()).map((entry) => entry.status)).toEqual(["confirmed", "uncertain"]);
  });
  it("never restores inflight or pending as executable work", () => {
    expect(
      recoverJournal([
        { key: "k1", batch: "b", handle: "rod", listId: "1", status: "inflight", time: 1 },
        { key: "k2", batch: "b", handle: "rod", listId: "2", status: "pending", time: 2 },
      ]).map((entry) => entry.status),
    ).toEqual(["uncertain", "uncertain"]);
  });
  it("keeps unresolved entries when clearing confirmed history", async () => {
    const { storage } = fixture();
    const journal = createListJournal(storage);
    await journal.load();
    const batch = await journal.begin("rod", ["1", "2"]);
    await journal.update(batch.entries[0].key, "confirmed");
    await journal.markUnfinished(batch.batch);
    await journal.clearResolved();
    expect(journal.entries().map((entry) => entry.status)).toEqual(["uncertain"]);
  });
});
