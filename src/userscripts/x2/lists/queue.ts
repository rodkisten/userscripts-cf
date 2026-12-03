import { HANDLE, LIST_ID, postAddMember, resolveUserId } from "@/userscripts/x2/lists/api.js";
import type { X2Http } from "@/userscripts/x2/lists/api.js";

export type QueueEntry = { id: string; status: "confirmed" | "uncertain"; message?: string };
async function executeListQueue(
  http: X2Http,
  handle: string,
  ids: readonly string[],
  signal: AbortSignal,
  onEntry: (entry: QueueEntry) => void,
  onProgress: (done: number, total: number) => void,
) {
  const unique = [...new Set(ids)];
  if (!HANDLE.test(handle) || unique.some((id) => !LIST_ID.test(id)))
    throw new Error("Lista ou usuário inválido.");
  if (!unique.length) return 0;
  signal.throwIfAborted();
  const userId = await resolveUserId(http, handle, signal);
  let done = 0;
  for (const id of unique) {
    signal.throwIfAborted();
    onProgress(done, unique.length);
    try {
      await postAddMember(http, id, handle, signal, userId);
    } catch (error) {
      const message = String(error);
      onEntry({ id, status: "uncertain", message });
      throw new Error(
        `${done}/${unique.length} confirmadas; verifique a lista ${id} antes de repetir. ${message}`,
      );
    }
    done++;
    onEntry({ id, status: "confirmed" });
    onProgress(done, unique.length);
  }
  return done;
}

/** Origin-wide exclusive lease where Web Locks is supported. Never queue silently. */
export async function runListQueue(...args: Parameters<typeof executeListQueue>): Promise<number> {
  const signal = args[3];
  signal.throwIfAborted();
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks) return executeListQueue(...args);
  return locks.request("x2-list-mutations-v1", { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error("Outra aba está executando uma fila de listas.");
    signal.throwIfAborted();
    return executeListQueue(...args);
  });
}
