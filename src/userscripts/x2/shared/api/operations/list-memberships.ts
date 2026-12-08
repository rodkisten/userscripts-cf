import type { X2Http } from "@/userscripts/x2/shared/api/types.js";
import { getX2Bootstrap } from "@/userscripts/x2/shared/api/bootstrap.js";
import { csrfToken, xSessionHeaders } from "@/userscripts/x2/shared/api/session.js";
import { graphqlError } from "@/userscripts/x2/shared/api/errors.js";
import { LIST_ID } from "@/userscripts/x2/shared/api/validators.js";
import { findCursor } from "@/userscripts/x2/shared/api/pagination.js";
import { HANDLE } from "@/userscripts/x2/shared/api/validators.js";
import { GQL_FEATURES } from "@/userscripts/x2/shared/api/features.js";
import { queryX } from "@/userscripts/x2/shared/api/client.js";

export function parseMembershipLists(raw: unknown) {
  const found = new Map<string, { id: string; name: string }>();
  const stack = [raw];
  let visited = 0;
  while (stack.length && visited++ < 30000) {
    const value = stack.pop();
    if (!value || typeof value !== "object") {
      continue;
    }
    if (Array.isArray(value)) {
      for (const entry of value) {
        stack.push(entry);
      }
      continue;
    }
    const row = value as Record<string, unknown>;
    const id = row.rest_id ?? row.id_str;
    if (
      typeof id === "string" &&
      LIST_ID.test(id) &&
      typeof row.name === "string" &&
      (row.__typename === "List" || "member_count" in row || "subscriber_count" in row)
    ) {
      found.set(id, { id, name: row.name });
    }
    stack.push(...Object.values(row));
  }
  return [...found.values()];
}

export async function readProfileMemberships(
  http: X2Http,
  bootstrapHttp: X2Http,
  handle: string,
  signal: AbortSignal,
) {
  if (!HANDLE.test(handle)) {
    throw new Error("Perfil inválido.");
  }
  const csrf = csrfToken();
  if (!csrf) {
    throw new Error("Sessão do X indisponível.");
  }
  const lists = new Map<string, { id: string; name: string }>();
  const seen = new Set<string>();
  try {
    const { ids } = await getX2Bootstrap(bootstrapHttp, signal);
    if (!ids.ListMemberships) {
      throw new Error("ListMemberships indisponível no bundle.");
    }
    const user = (await queryX(
      http,
      "UserByScreenName",
      { screen_name: handle, withSafetyModeUserFields: true },
      signal,
      { operationId: ids.UserByScreenName },
    )) as {
      data?: {
        user?: {
          result?: { rest_id?: string; core?: { screen_name?: string }; legacy?: { screen_name?: string } };
        };
      };
    };
    const profile = user.data?.user?.result;
    const userId = profile?.rest_id;
    const resolvedHandle = profile?.core?.screen_name ?? profile?.legacy?.screen_name;
    if (!userId || !/^\d+$/.test(userId) || resolvedHandle?.toLowerCase() !== handle.toLowerCase()) {
      throw new Error("ID do perfil não encontrado.");
    }
    let cursor = "";
    for (let page = 0; page < 10; page++) {
      signal.throwIfAborted();
      const url = new URL("/i/api/graphql/" + ids.ListMemberships + "/ListMemberships", location.origin);
      url.searchParams.set("variables", JSON.stringify({ userId, count: 50, ...(cursor ? { cursor } : {}) }));
      url.searchParams.set("features", JSON.stringify(GQL_FEATURES));
      const response = await http.request(url, {
        method: "GET",
        signal,
        credentials: "include",
        cacheMode: "off",
        timeoutMs: 15000,
        headers: xSessionHeaders(csrf),
      });
      const raw = await response.json();
      const error = graphqlError(raw);
      if (!response.ok || error || !raw?.data) {
        throw new Error(error || "Memberships: HTTP " + response.status);
      }
      for (const list of parseMembershipLists(raw)) {
        lists.set(list.id, list);
      }
      const next = findCursor(raw);
      if (!next) {
        return { items: [...lists.values()], source: "graphql", partial: false };
      }
      if (seen.has(next)) {
        return { items: [...lists.values()], source: "graphql", partial: true };
      }
      seen.add(next);
      cursor = next;
    }
    return { items: [...lists.values()], source: "graphql", partial: true };
  } catch (error) {
    signal.throwIfAborted();
    if (lists.size) {
      return { items: [...lists.values()], source: "graphql", partial: true };
    }
    let cursor = "-1";
    seen.clear();
    for (let page = 0; page < 10; page++) {
      signal.throwIfAborted();
      const url = new URL("/i/api/1.1/lists/memberships.json", location.origin);
      url.search = new URLSearchParams({ screen_name: handle, count: "200", cursor }).toString();
      const response = await http.request(url, {
        method: "GET",
        signal,
        credentials: "include",
        cacheMode: "off",
        timeoutMs: 15000,
        headers: xSessionHeaders(csrf),
      });
      const raw = await response.json();
      if (!response.ok || !Array.isArray(raw?.lists)) {
        throw new Error("Memberships indisponível: " + String(error) + " / HTTP " + response.status);
      }
      for (const list of parseMembershipLists(raw.lists)) {
        lists.set(list.id, list);
      }
      const next = String(raw.next_cursor_str ?? "0");
      if (next === "0") {
        return { items: [...lists.values()], source: "rest", partial: false };
      }
      if (seen.has(next)) {
        break;
      }
      seen.add(next);
      cursor = next;
    }
    return { items: [...lists.values()], source: "rest", partial: true };
  }
}
