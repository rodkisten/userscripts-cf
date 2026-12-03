/** Native X list operations, isolated from RodX and deliberately fail-closed. */
import type { X2Http } from "@/userscripts/x2/shared/api/types.js";
export type { X2Http } from "@/userscripts/x2/shared/api/types.js";
export {
  GQL_OPS,
  GQL_URL,
  ARTICLE_FIELD_TOGGLES,
  GQL_FEATURES,
} from "@/userscripts/x2/shared/api/catalog.js";
export { buildQueryUrl, queryX, createXApi } from "@/userscripts/x2/shared/api/client.js";
export type { XQueryOperation } from "@/userscripts/x2/shared/api/client.js";

export const LIST_ID = /^\d{1,30}$/;
export const HANDLE = /^[a-zA-Z0-9_]{1,15}$/;
export const LIST_ROUTE = /^\/(?:(?:i|[a-zA-Z0-9_]{1,15})\/)?lists\/(\d{1,30})(?:\/|$)/;
const API_ROOT = "/i/api/";
const GRAPHQL_ADD_ID = "vWPi0CTMoPFsjsL6W4IynQ"; // Historical X operation ID, subject to rotation.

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

function csrf(): string {
  const raw = document.cookie.match(/(?:^|;\s*)ct0=([^;]+)/)?.[1] || "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}

function responseError(data: unknown): string {
  if (data && typeof data === "object" && "errors" in data && Array.isArray(data.errors)) {
    return data.errors
      .map((value: unknown) =>
        value && typeof value === "object" && "message" in value ? String(value.message) : "Erro GraphQL",
      )
      .join("; ");
  }
  return "";
}

export async function postAddMember(
  http: X2Http,
  listId: string,
  handle: string,
  signal: AbortSignal,
  userId = "",
): Promise<void> {
  if (!LIST_ID.test(listId) || !HANDLE.test(handle) || (userId && !LIST_ID.test(userId))) {
    throw new Error("Lista ou usuário inválido.");
  }
  const token = csrf();
  if (!token) {
    throw new Error("Cookie CSRF ct0 indisponível. Entre no X antes de adicionar.");
  }

  const graphql = Boolean(userId);
  const path = graphql
    ? `${API_ROOT}graphql/${GRAPHQL_ADD_ID}/ListAddMember`
    : `${API_ROOT}1.1/lists/members/create.json`;
  const features = {
    profile_label_improvements_pcf_label_in_post_enabled: false,
    responsive_web_profile_redirect_enabled: false,
    rweb_tipjar_consumption_enabled: false,
    verified_phone_label_enabled: false,
    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
    responsive_web_graphql_timeline_navigation_enabled: true,
  };
  const body = graphql
    ? JSON.stringify({ variables: { listId, userId }, features, queryId: GRAPHQL_ADD_ID })
    : new URLSearchParams({ list_id: listId, screen_name: handle }).toString();
  const response = await http.request(new URL(path, location.origin), {
    method: "POST",
    credentials: "include",
    cacheMode: "off",
    timeoutMs: 15000,
    signal,
    headers: {
      "content-type": graphql ? "application/json" : "application/x-www-form-urlencoded",
      "x-csrf-token": token,
      "x-twitter-active-user": "yes",
      "x-twitter-auth-type": "OAuth2Session",
    },
    body,
  });
  const data: unknown = await response.json().catch(() => null);
  const error = responseError(data);
  if (!response.ok || error) {
    throw new Error(
      error ||
        `X HTTP ${response.status}. A sessão pode exigir o Bearer [REDACTED]; nenhuma alteração foi confirmada.`,
    );
  }
  if (!data || typeof data !== "object" || (graphql && !("data" in data))) {
    throw new Error("O X não confirmou a inclusão. Verifique a lista antes de repetir.");
  }
}
