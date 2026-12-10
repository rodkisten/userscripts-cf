/** Native X list operations, isolated from RodX and deliberately fail-closed. */
import { readAccountLists } from "@/userscripts/x2/shared/api/account-lists.js";
export { readAccountLists };
import { LIST_ID, HANDLE } from "@/userscripts/x2/shared/api/validators.js";
import { operation as userByScreenName } from "@/userscripts/x2/shared/api/operations/user-by-screen-name.js";

export async function resolveUserId(http: X2Http, handle: string, signal: AbortSignal): Promise<string> {
  if (!HANDLE.test(handle)) {
    throw new Error("Usuário inválido.");
  }
  const raw = await createXApi(http, signal).request(userByScreenName, { screen_name: handle });
  const result = (
    raw as {
      data?: {
        user?: {
          result?: { rest_id?: unknown; core?: { screen_name?: string }; legacy?: { screen_name?: string } };
        };
      };
    }
  )?.data?.user?.result;
  const name = result?.core?.screen_name ?? result?.legacy?.screen_name;
  if (
    typeof result?.rest_id !== "string" ||
    !LIST_ID.test(result.rest_id) ||
    typeof name !== "string" ||
    name.toLowerCase() !== handle.toLowerCase()
  ) {
    throw new Error("O X não confirmou a identidade do usuário.");
  }
  return result.rest_id;
}
import { createXApi } from "@/userscripts/x2/shared/api/client.js";
import { operation as listMembers } from "@/userscripts/x2/shared/api/operations/list-members.js";
import type { X2Http, XEntity } from "@/userscripts/x2/shared/api/types.js";

export async function* readMembers(
  http: X2Http,
  listId: string,
  signal: AbortSignal,
): AsyncGenerator<XEntity> {
  if (!LIST_ID.test(listId)) {
    throw new Error("ID de lista inválido.");
  }
  yield* createXApi(http, signal).items(listMembers, { listId, count: 20 }, "user", {
    limit: 100,
    maxPages: 10,
  });
}
export type { X2Http } from "@/userscripts/x2/shared/api/types.js";
export {
  GQL_OPS,
  GQL_URL,
  ARTICLE_FIELD_TOGGLES,
  GQL_FEATURES,
} from "@/userscripts/x2/shared/api/catalog.js";
export { buildQueryUrl, queryX, createXApi } from "@/userscripts/x2/shared/api/client.js";
export type { XQueryOperation } from "@/userscripts/x2/shared/api/client.js";

export { LIST_ID, HANDLE } from "@/userscripts/x2/shared/api/validators.js";
export const LIST_ROUTE = /^\/(?:(?:i|[a-zA-Z0-9_]{1,15})\/)?lists\/(\d{1,30})(?:\/|$)/;
export function listFromHref(href: string, origin: string): string | null {
  try {
    const url = new URL(href, origin);
    return url.origin === origin ? url.pathname.match(LIST_ROUTE)?.[1] || null : null;
  } catch {
    return null;
  }
}

export function profileFromPath(path: string): string | null {
  const match = path.match(/^\/([a-zA-Z0-9_]{1,15})(?:\/(?:with_replies|media|highlights|articles))?\/?$/);
  const reserved =
    /^(?:home|explore|search|i|messages|notifications|settings|lists|compose|login|signup|bookmarks|premium|communities|jobs)$/i;

  return match && !reserved.test(match[1]) ? match[1] : null;
}

export function searchHref(listId: string, media: "all" | "video" | "media" = "video", reposts = false): string {
  if (!LIST_ID.test(listId)) {
    throw new Error("ID de lista inválido.");
  }

  const filter =
    media === "video"
      ? " filter:native_video"
      : media === "media"
        ? " (filter:images OR filter:native_video)"
        : "";
  return (
    "/search?" +
    new URLSearchParams({
      q: "list:" + listId + (reposts ? "" : " -filter:retweets") + " -filter:replies" + filter,
      src: "typed_query",
      f: "live",
    })
  );
}

export { postAddMember } from "@/userscripts/x2/shared/api/operations/list-add-member.js";
