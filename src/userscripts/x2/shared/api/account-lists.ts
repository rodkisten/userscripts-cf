import type { X2Http } from "@/userscripts/x2/shared/api/types.js";
import { csrfToken, xSessionHeaders, setClientBearer } from "@/userscripts/x2/shared/api/session.js";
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
      stack.push(...value);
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
  const bundle = [...document.scripts]
    .map((script) => script.src)
    .find((src) => /^https:\/\/abs\.twimg\.com\/responsive-web\/.*\/main\.[^/]+\.js$/.test(src));
  if (!bundle) {
    throw new Error("Bundle atual do X não encontrado.");
  }
  const source = await bootstrapHttp.request(bundle, {
    signal,
    transport: "gm",
    cacheMode: "on",
    timeoutMs: 30000,
  });
  if (!source.ok) {
    throw new Error("Bundle do X: HTTP " + source.status);
  }
  const code = await source.text();
  const bearer = code.match(/AAAA[A-Za-z0-9%_-]{70,250}/)?.[0];
  if (!bearer) {
    throw new Error("Credencial pública do cliente X não encontrada.");
  }
  setClientBearer(bearer);
  const operation = [
    ...code.matchAll(/queryId:["']([\w-]{8,64})["'],operationName:["']ListsManagementPageTimeline["']/g),
  ][0];
  if (!operation) {
    throw new Error("Operação ListsManagementPageTimeline indisponível no bundle atual.");
  }
  const context = code.slice(operation.index, (operation.index ?? 0) + 5000);
  const flags = context.match(/featureSwitches:\[([^\]]*)\]/)?.[1] ?? "";
  const features = Object.fromEntries([...flags.matchAll(/["']([^"']+)["']/g)].map((m) => [m[1], false]));
  const lists = new Map<string, { id: string; name: string }>();
  const seen = new Set<string>();
  let cursor = "";
  for (let page = 0; page < 40; page++) {
    signal.throwIfAborted();
    const url = new URL("/i/api/graphql/" + operation[1] + "/ListsManagementPageTimeline", location.origin);
    url.searchParams.set("variables", JSON.stringify({ count: 100, ...(cursor ? { cursor } : {}) }));
    url.searchParams.set("features", JSON.stringify(features));
    const response = await http.request(url, {
      signal,
      credentials: "include",
      transport: "fetch",
      cacheMode: "off",
      timeoutMs: 15000,
      headers: { ...xSessionHeaders(csrf), authorization: "Bearer " + bearer },
    });
    const raw = await response.json().catch(() => null);
    const error = graphqlError(raw);
    if (!response.ok || error || !raw || typeof raw !== "object" || !("data" in raw)) {
      throw new Error(error || "Listas do X: HTTP " + response.status);
    }
    for (const list of parseAccountLists(raw)) {
      lists.set(list.id, list);
    }
    const next =
      JSON.stringify(raw).match(/"cursorType":"Bottom","value":"([^"]+)"/)?.[1] ??
      JSON.stringify(raw).match(/"value":"([^"]+)","cursorType":"Bottom"/)?.[1] ??
      "";
    if (!next || seen.has(next)) {
      return [...lists.values()];
    }
    seen.add(next);
    cursor = next;
  }
  throw new Error("Paginação de listas excedeu o limite de segurança.");
}
