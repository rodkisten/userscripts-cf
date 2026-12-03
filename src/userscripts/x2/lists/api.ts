/** Native X list operations, isolated from RodX and deliberately fail-closed. */
import { LIST_ID } from "@/userscripts/x2/shared/api/validators.js";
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

export function searchHref(listId: string): string {
  if (!LIST_ID.test(listId)) {
    throw new Error("ID de lista inválido.");
  }

  return "/search?" + new URLSearchParams({ q: "list:" + listId, src: "typed_query", f: "live" });
}

export { postAddMember } from "@/userscripts/x2/shared/api/operations/list-add-member.js";
