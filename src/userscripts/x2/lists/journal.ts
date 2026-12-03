import { HANDLE, LIST_ID } from "@/userscripts/x2/lists/api.js";

export const JOURNAL_KEY = "x2.lists.journal.v1";

export type JournalStatus = "pending" | "inflight" | "confirmed" | "uncertain" | "cancelled";
export interface JournalEntry {
  key: string;
  batch: string;
  handle: string;
  listId: string;
  action?: "add" | "remove" | "follow" | "disableReposts";
  status: JournalStatus;
  time: number;
  message?: string;
}
export interface JournalStorage {
  get(key: string, fallback?: unknown): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}
const limit = 200;
const statuses: ReadonlySet<string> = new Set(["pending", "inflight", "confirmed", "uncertain", "cancelled"]);

function validate(value: unknown): value is JournalEntry {
  if (!value || typeof value !== "object") {
    return false;
  }
  const entry = value as Partial<JournalEntry>;
  return (
    typeof entry.key === "string" &&
    entry.key.length <= 100 &&
    typeof entry.batch === "string" &&
    entry.batch.length <= 100 &&
    typeof entry.handle === "string" &&
    HANDLE.test(entry.handle) &&
    typeof entry.listId === "string" &&
    (entry.action === undefined || ["add", "remove", "follow", "disableReposts"].includes(entry.action)) &&
    (entry.action === "follow" || entry.action === "disableReposts"
      ? entry.listId === ""
      : LIST_ID.test(entry.listId)) &&
    typeof entry.status === "string" &&
    statuses.has(entry.status) &&
    typeof entry.time === "number" &&
    Number.isFinite(entry.time) &&
    (entry.message === undefined || (typeof entry.message === "string" && entry.message.length <= 500))
  );
}

export function recoverJournal(value: unknown): JournalEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const entries: JournalEntry[] = [];
  for (const item of value.slice(-limit * 2)) {
    if (!validate(item) || seen.has(item.key)) {
      continue;
    }
    seen.add(item.key);
    entries.push({
      ...item,
      status: item.status === "confirmed" || item.status === "cancelled" ? item.status : "uncertain",
      message:
        item.status === "confirmed" || item.status === "cancelled"
          ? item.message
          : "Verifique no X antes de qualquer nova operação.",
    });
  }
  return entries.slice(-limit);
}
export function createListJournal(storage: JournalStorage, account?: string | null) {
  const storageKey = account === undefined ? JOURNAL_KEY : JOURNAL_KEY + "." + account;
  const assertIdentity = () => {
    if (account === null) {
      throw new Error("Conta não identificada; histórico indisponível.");
    }
  };
  let entries: JournalEntry[] = [];
  let pending: Promise<void> = Promise.resolve();
  const write = () => {
    const snapshot = entries.map((entry) => ({ ...entry }));
    pending = pending.catch(() => {}).then(() => storage.set(storageKey, snapshot));
    return pending;
  };
  return {
    async load() {
      assertIdentity();
      entries = recoverJournal(await storage.get(storageKey, []));
      await write();
      return entries.map((entry) => ({ ...entry }));
    },
    entries() {
      return entries.map((entry) => ({ ...entry }));
    },
    async begin(handle: string, ids: readonly string[], action: NonNullable<JournalEntry["action"]> = "add") {
      assertIdentity();
      if (
        !HANDLE.test(handle) ||
        ids.some((id) => (action === "follow" || action === "disableReposts" ? id !== "" : !LIST_ID.test(id)))
      ) {
        throw new Error("Lista ou usuário inválido.");
      }
      const batch = crypto.randomUUID();
      const next = [...new Set(ids)].map((id): JournalEntry => ({
        key: batch + ":" + id,
        batch,
        handle,
        listId: id,
        action,
        status: "pending",
        time: Date.now(),
      }));
      entries = [...entries, ...next].slice(-limit);
      await write();
      return { batch, entries: next };
    },
    async update(key: string, status: JournalStatus, message?: string) {
      entries = entries.map((entry) =>
        entry.key === key ? { ...entry, status, message: message?.slice(0, 500), time: Date.now() } : entry,
      );
      await write();
    },
    async markUnfinished(batch: string) {
      entries = entries.map((entry) =>
        entry.batch === batch && (entry.status === "pending" || entry.status === "inflight")
          ? {
              ...entry,
              status: "uncertain",
              message: "Operação interrompida. Verifique no X.",
              time: Date.now(),
            }
          : entry,
      );
      await write();
    },
    async clearResolved() {
      entries = entries.filter((entry) => entry.status !== "confirmed" && entry.status !== "cancelled");
      await write();
    },
  };
}
export type ListJournal = ReturnType<typeof createListJournal>;
