import type { X2Http } from "@/userscripts/x2/shared/api/types.js";
import { LIST_ID, HANDLE } from "@/userscripts/x2/shared/api/validators.js";
import { csrfToken, xSessionHeaders } from "@/userscripts/x2/shared/api/session.js";
import { graphqlError } from "@/userscripts/x2/shared/api/errors.js";

/** Historical ListAddMember operation; supports GraphQL and native REST fallback. */
const API_ROOT = "/i/api/";
const GRAPHQL_ADD_ID = "vWPi0CTMoPFsjsL6W4IynQ"; // Historical X operation ID, subject to rotation.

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
  const token = csrfToken();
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
      ...xSessionHeaders(token),
      "content-type": graphql ? "application/json" : "application/x-www-form-urlencoded",
    },
    body,
  });
  if (response.status === 429) {
    const retryAfter = response.headers.get("retry-after");
    const reset = response.headers.get("x-rate-limit-reset");
    const hint = retryAfter ? ` Retry-After: ${retryAfter}.` : reset ? ` Reset: ${reset}.` : "";
    throw new Error(
      "Limite de requisições do X atingido (HTTP 429)." + hint + " Verifique a lista antes de repetir.",
    );
  }
  const data: unknown = await response.json().catch(() => null);
  const error = graphqlError(data);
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
