import type { X2Http } from "@/userscripts/x2/shared/api/types.js";
import { csrfToken, xSessionHeaders } from "@/userscripts/x2/shared/api/session.js";
import { getX2Bootstrap } from "@/userscripts/x2/shared/api/bootstrap.js";
import { findCursor } from "@/userscripts/x2/shared/api/pagination.js";
import { LIST_ID } from "@/userscripts/x2/shared/api/validators.js";
import { graphqlError } from "@/userscripts/x2/shared/api/errors.js";

export function parseAccountLists(raw: unknown) {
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

export async function readAccountLists(http: X2Http, signal: AbortSignal, bootstrapHttp: X2Http = http) {
  const csrf = csrfToken();
  if (!csrf) {
    throw new Error("Sessão do X indisponível: ct0 ausente.");
  }
  const { ids, features } = await getX2Bootstrap(bootstrapHttp, signal);
  const operationId = ids.ListsManagementPageTimeline;
  if (!operationId) {
    throw new Error("Operação ListsManagementPageTimeline indisponível no bundle atual.");
  }
  const lists = new Map<string, { id: string; name: string }>();
  const seen = new Set<string>();
  let cursor = "";
  for (let page = 0; page < 40; page++) {
    signal.throwIfAborted();
    const url = new URL("/i/api/graphql/" + operationId + "/ListsManagementPageTimeline", location.origin);
    url.searchParams.set("variables", JSON.stringify({ count: 100, ...(cursor ? { cursor } : {}) }));
    url.searchParams.set("features", JSON.stringify(features));
    const response = await http.request(url, {
      method: "GET",
      signal,
      credentials: "include",
      cacheMode: "off",
      timeoutMs: 15000,
      headers: xSessionHeaders(csrf),
    });
    const raw = await response.json().catch(() => null);
    const error = graphqlError(raw);
    if (
      !response.ok ||
      error ||
      !raw ||
      typeof raw !== "object" ||
      !("data" in raw) ||
      !raw.data ||
      typeof raw.data !== "object"
    ) {
      throw new Error(error || "Listas do X: HTTP " + response.status);
    }
    for (const list of parseAccountLists(raw)) {
      lists.set(list.id, list);
    }
    const next = findCursor(raw) ?? "";
    if (!next) {
      return [...lists.values()];
    }
    if (seen.has(next)) {
      throw new Error("Paginação de listas retornou um cursor repetido.");
    }
    seen.add(next);
    cursor = next;
  }
  throw new Error("Paginação de listas excedeu o limite de segurança.");
}
