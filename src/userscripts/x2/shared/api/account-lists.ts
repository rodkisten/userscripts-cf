import type { X2Http } from "@/userscripts/x2/shared/api/types.js";
import { csrfToken, xSessionHeaders } from "@/userscripts/x2/shared/api/session.js";
import { getX2Bootstrap } from "@/userscripts/x2/shared/api/bootstrap.js";
import { findCursor } from "@/userscripts/x2/shared/api/pagination.js";
import { LIST_ID } from "@/userscripts/x2/shared/api/validators.js";
import { graphqlError } from "@/userscripts/x2/shared/api/errors.js";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function accountInstructions(raw: unknown): unknown[] | null {
  const viewer = record(record(record(raw).data).viewer);
  const timeline = record(record(viewer.list_management_timeline).timeline);
  return Array.isArray(timeline.instructions) ? timeline.instructions : null;
}

export function parseAccountLists(raw: unknown) {
  const found = new Map<string, { id: string; name: string }>();
  for (const instruction of accountInstructions(raw) ?? []) {
    const entries = record(instruction).entries;
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      const row = record(entry);
      if (typeof row.entryId !== "string" || !row.entryId.startsWith("owned-subscribed-list-module")) continue;
      const items = record(row.content).items;
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        const list = record(record(record(record(item).item).itemContent).list);
        const id = list.rest_id ?? list.id_str;
        if (typeof id === "string" && LIST_ID.test(id) && typeof list.name === "string") {
          found.set(id, { id, name: list.name });
        }
      }
    }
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
      !raw ||
      typeof raw !== "object" ||
      !("data" in raw) ||
      !raw.data ||
      typeof raw.data !== "object" ||
      !accountInstructions(raw)
    ) {
      throw new Error(error || "Listas do X: HTTP " + response.status);
    }
    for (const list of parseAccountLists(raw)) {
      lists.set(list.id, list);
    }
    const terminated = accountInstructions(raw)?.some((instruction) => {
      const row = record(instruction);
      return row.type === "TimelineTerminateTimeline" && row.direction === "Bottom";
    });
    if (terminated) return [...lists.values()];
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
