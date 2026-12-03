import { HANDLE, LIST_ID, postAddMember, resolveUserId } from "@/userscripts/x2/lists/api.js";
import type { X2Http } from "@/userscripts/x2/lists/api.js";

export type QueueEntry = { id: string; status: "confirmed" | "uncertain"; message?: string };
export async function runListQueue(http: X2Http, handle: string, ids: readonly string[], signal: AbortSignal, onEntry: (entry: QueueEntry) => void, onProgress: (done: number, total: number) => void) {
  const unique = [...new Set(ids)];
  if (!HANDLE.test(handle) || unique.some((id) => !LIST_ID.test(id))) throw new Error("Lista ou usuário inválido.");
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
      throw new Error(`${done}/${unique.length} confirmadas; verifique a lista ${id} antes de repetir. ${message}`);
    }
    done++;
    onEntry({ id, status: "confirmed" });
    onProgress(done, unique.length);
  }
  return done;
}
