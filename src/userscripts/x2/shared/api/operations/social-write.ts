import type { X2Http } from "@/userscripts/x2/shared/api/types.js";
import { csrfToken, xSessionHeaders } from "@/userscripts/x2/shared/api/session.js";
import { HANDLE, LIST_ID } from "@/userscripts/x2/shared/api/validators.js";
import { NativeRateLimitError, retryDeadline } from "@/userscripts/x2/shared/mutations/rate-limit.js";
import { graphqlError } from "@/userscripts/x2/shared/api/errors.js";

export type SocialAction = "remove" | "follow" | "disableReposts";

export async function socialWrite(
  http: X2Http,
  action: SocialAction,
  handle: string,
  signal: AbortSignal,
  listId = "",
) {
  if (!HANDLE.test(handle) || (action === "remove" && !LIST_ID.test(listId))) {
    throw new Error("Usuário ou lista inválida.");
  }
  const csrf = csrfToken();
  if (!csrf) {
    throw new Error("Sessão indisponível.");
  }
  const path = {
    remove: "lists/members/destroy.json",
    follow: "friendships/create.json",
    disableReposts: "friendships/update.json",
  }[action];
  const form = new URLSearchParams({ screen_name: handle });
  if (action === "remove") {
    form.set("list_id", listId);
  }
  if (action === "follow") {
    form.set("follow", "true");
  }
  if (action === "disableReposts") {
    form.set("retweets", "false");
  }
  signal.throwIfAborted();
  const response = await http.request(new URL("/i/api/1.1/" + path, location.origin), {
    method: "POST",
    signal,
    credentials: "include",
    cacheMode: "off",
    timeoutMs: 15000,
    headers: { ...xSessionHeaders(csrf), "content-type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  if (response.status === 429) {
    throw new NativeRateLimitError(retryDeadline(response.headers));
  }
  const data: unknown = await response.json().catch(() => null);
  const error = graphqlError(data);
  if (!response.ok || error || !data || typeof data !== "object") {
    throw new Error(
      error || "Operação não confirmada (HTTP " + response.status + "). Confira no X antes de repetir.",
    );
  }
}
