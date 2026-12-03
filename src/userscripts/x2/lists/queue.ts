import { HANDLE, LIST_ID, postAddMember, resolveUserId } from "@/userscripts/x2/lists/api.js";
import type { X2Http } from "@/userscripts/x2/lists/api.js";
import { socialWrite } from "@/userscripts/x2/shared/api/operations/social-write.js";
import type { WriteBudget } from "@/userscripts/x2/shared/mutations/rate-limit.js";
import type { ListJournal } from "@/userscripts/x2/lists/journal.js";
import { guardedMutation, withMutationLease } from "@/userscripts/x2/shared/mutations/engine.js";

export type QueueEntry = { id: string; status: "confirmed" | "uncertain"; message?: string };
export interface QueueOptions {
  journal?: ListJournal;
  budget?: WriteBudget;
  follow?: boolean;
  disableReposts?: boolean;
  assertAccount?: () => void;
  waitUntilReady?: (signal: AbortSignal) => Promise<void>;
}
async function executeListQueue(
  http: X2Http,
  handle: string,
  ids: readonly string[],
  signal: AbortSignal,
  onEntry: (entry: QueueEntry) => void,
  onProgress: (done: number, total: number) => void,
  options: QueueOptions = {},
) {
  const unique = [...new Set(ids)];
  if (!HANDLE.test(handle) || unique.some((id) => !LIST_ID.test(id))) {
    throw new Error("Lista ou usuário inválido.");
  }
  if (!unique.length) {
    return 0;
  }
  signal.throwIfAborted();
  options.assertAccount?.();
  const journal = options.journal;
  let batch = "";
  let entries: ReadonlyMap<string, string> = new Map();
  if (journal) {
    const created = await journal.begin(handle, unique);
    batch = created.batch;
    entries = new Map(created.entries.map((entry) => [entry.listId, entry.key]));
  }
  let done = 0;
  try {
    signal.throwIfAborted();
    options.assertAccount?.();
    const userId = await resolveUserId(http, handle, signal);
    for (const id of unique) {
      await options.waitUntilReady?.(signal);
      signal.throwIfAborted();
      options.assertAccount?.();
      onProgress(done, unique.length);
      await options.budget?.reserve();
      const key = entries.get(id);
      if (journal && key) {
        await journal.update(key, "inflight");
      }
      try {
        await guardedMutation(options.assertAccount ?? (() => {}), signal, () =>
          postAddMember(http, id, handle, signal, userId),
        );
      } catch (error) {
        await options.budget?.block(error);
        const message = String(error);
        if (journal && key) {
          await journal.update(key, "uncertain", message);
        }
        onEntry({ id, status: "uncertain", message });
        throw new Error(
          `${done}/${unique.length} confirmadas; verifique a lista ${id} antes de repetir. ${message}`,
        );
      }
      if (journal && key) {
        await journal.update(key, "confirmed");
      }
      done++;
      onEntry({ id, status: "confirmed" });
      onProgress(done, unique.length);
    }
    for (const action of ["follow", "disableReposts"] as const) {
      if (!options[action]) {
        continue;
      }
      await options.waitUntilReady?.(signal);
      signal.throwIfAborted();
      options.assertAccount?.();
      await options.budget?.reserve();
      const social = await journal?.begin(handle, [""], action);
      const socialKey = social?.entries[0]?.key;
      if (socialKey) {
        await journal?.update(socialKey, "inflight");
      }
      try {
        await guardedMutation(options.assertAccount ?? (() => {}), signal, () =>
          socialWrite(http, action, handle, signal),
        );
        if (socialKey) {
          await journal?.update(socialKey, "confirmed");
        }
      } catch (error) {
        await options.budget?.block(error);
        if (socialKey) {
          await journal?.update(socialKey, "uncertain", String(error));
        }
        throw new Error(
          `${done}/${unique.length} listas confirmadas; ação ${action} não confirmada. Confira no X antes de repetir. ${String(error)}`,
        );
      }
    }
    return done;
  } finally {
    if (journal && batch) {
      await journal.markUnfinished(batch);
    }
  }
}

/** Origin-wide exclusive lease where Web Locks is supported. Never queue silently. */
export async function runListQueue(...args: Parameters<typeof executeListQueue>): Promise<number> {
  const signal = args[3];
  signal.throwIfAborted();
  return withMutationLease("x2-list-mutations-v1", signal, () => executeListQueue(...args));
}
