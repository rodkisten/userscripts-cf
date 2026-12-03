import { ARTICLE_FIELD_TOGGLES, GQL_FEATURES, GQL_OPS } from "@/userscripts/x2/shared/api/catalog.js";
import { discoverOperationIds, isSafeOperationId, type XOperationName } from "@/userscripts/x2/shared/api/discovery.js";
import { normalizeEntries } from "@/userscripts/x2/shared/api/normalize.js";
import { extractEntries, findCursor } from "@/userscripts/x2/shared/api/pagination.js";
import type { X2Http, XEntity, XOperation } from "@/userscripts/x2/shared/api/types.js";

export type XQueryOperation = keyof typeof GQL_OPS;
export interface QueryOptions {
  features?: Record<string, boolean>;
  fieldToggles?: Record<string, boolean>;
  timeoutMs?: number;
  operationId?: string;
}

export function buildQueryUrl(
  operation: XQueryOperation,
  variables: Record<string, unknown>,
  features: Record<string, boolean> = {},
  fieldToggles?: Record<string, boolean>,
  origin = location.origin,
  operationId = GQL_OPS[operation].split("/")[0],
): URL {
  if (!isSafeOperationId(operationId)) throw new Error("Invalid X GraphQL operation ID");
  const url = new URL(`/i/api/graphql/${operationId}/${operation}`, origin);
  url.searchParams.set("variables", JSON.stringify(variables));
  url.searchParams.set("features", JSON.stringify({ ...GQL_FEATURES, ...features }));
  if (fieldToggles) url.searchParams.set("fieldToggles", JSON.stringify(fieldToggles));
  return url;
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
  if (!data || typeof data !== "object" || !("errors" in data) || !Array.isArray(data.errors)) return "";
  return data.errors
    .map((item: unknown) =>
      item && typeof item === "object" && "message" in item ? String(item.message) : "GraphQL error",
    )
    .join("; ");
}

export async function queryX(
  http: X2Http,
  operation: XQueryOperation,
  variables: Record<string, unknown>,
  signal: AbortSignal,
  options: QueryOptions = {},
): Promise<unknown> {
  if (signal.aborted) throw new DOMException("X request aborted", "AbortError");
  const token = csrf();
  if (!token) throw new Error("Cookie CSRF ct0 indisponível.");
  const response = await http.request(
    buildQueryUrl(
      operation,
      variables,
      options.features,
      options.fieldToggles,
      location.origin,
      options.operationId,
    ),
    {
      method: "GET",
      credentials: "include",
      cacheMode: "off",
      signal,
      timeoutMs: options.timeoutMs ?? 15000,
      headers: {
        "x-csrf-token": token,
        "x-twitter-active-user": "yes",
        "x-twitter-auth-type": "OAuth2Session",
      },
    },
  );
  const data: unknown = await response.json().catch(() => null);
  const error = responseError(data);
  if (!response.ok || error || data === null) throw new Error(error || `X GraphQL HTTP ${response.status}`);
  return data;
}

export interface PageOptions extends QueryOptions {
  limit?: number;
  maxPages?: number;
  cursorType?: string;
}
export interface XPage {
  raw: unknown;
  entries: unknown[];
  cursor: string | null;
}

export function createXApi(http: X2Http, signal: AbortSignal) {
  const ids: Partial<Record<XOperationName, string>> = {};
  const request = <Input>(operation: XOperation<Input>, input: Input, options: QueryOptions = {}) => {
    return queryX(http, operation.name as XQueryOperation, operation.variables(input), signal, {
      ...options,
      features: { ...operation.features, ...options.features },
      fieldToggles: { ...operation.fieldToggles, ...options.fieldToggles },
      operationId: options.operationId ?? ids[operation.name as XOperationName],
    });
  };

  async function* pages<Input>(
    operation: XOperation<Input>,
    input: Input,
    options: PageOptions = {},
  ): AsyncGenerator<XPage> {
    const visitedCursors = new Set<string>();
    let cursor: string | null = null;
    let emptyPages = 0;
    let entriesCount = 0;
    const maxPages = Math.min(Math.max(1, options.maxPages ?? 40), 200);
    for (let page = 0; page < maxPages; page++) {
      if (signal.aborted) throw new DOMException("X request aborted", "AbortError");
      const variables = operation.variables(input);
      if (cursor) variables.cursor = cursor;
      const raw = await queryX(http, operation.name as XQueryOperation, variables, signal, {
        ...options,
        features: { ...operation.features, ...options.features },
        fieldToggles: { ...operation.fieldToggles, ...options.fieldToggles },
        operationId: options.operationId ?? ids[operation.name as XOperationName],
      });
      const entries = extractEntries(raw);
      const next = findCursor(raw, options.cursorType);
      if (next && visitedCursors.has(next)) return;
      if (next) visitedCursors.add(next);
      entriesCount += entries.length;
      emptyPages = entries.length === 0 ? emptyPages + 1 : 0;
      yield { raw, entries, cursor: next };
      if (!next || emptyPages >= 3 || (options.limit && options.limit > 0 && entriesCount >= options.limit))
        return;
      cursor = next;
    }
  }

  async function* items<Input>(
    operation: XOperation<Input>,
    input: Input,
    kind: XEntity["kind"],
    options: PageOptions = {},
  ): AsyncGenerator<XEntity> {
    const seen = new Set<string>();
    let emitted = 0;
    for await (const page of pages(operation, input, { ...options, limit: undefined })) {
      for (const item of normalizeEntries(page.entries, kind)) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        yield item;
        emitted++;
        if (options.limit && options.limit > 0 && emitted >= options.limit) return;
      }
    }
  }

  return {
    request,
    pages,
    items,
    /** Supply the fetched X client JavaScript explicitly; only recognized operation IDs are recorded. */
    discoverFromBundle(source: string) {
      Object.assign(ids, discoverOperationIds(source));
      return { ...ids };
    },
    /** Opt-in ID refresh from the currently loaded, trusted X main bundle. */
    async refreshFromCurrentPage() {
      if (signal.aborted) throw new DOMException("X request aborted", "AbortError");
      const script = [...document.scripts].map((node) => node.src).find((source) => {
        try {
          const url = new URL(source);
          return url.protocol === "https:" && url.hostname === "abs.twimg.com" &&
            url.pathname.startsWith("/responsive-web/") && /\/main\.[^/]+\.js$/.test(url.pathname);
        } catch {
          return false;
        }
      });
      if (!script) throw new Error("X main bundle not found on this page");
      const response = await http.request(script, {
        method: "GET", signal, transport: "gm", cacheMode: "on", timeoutMs: 30000,
      });
      if (!response.ok) throw new Error(`X bundle HTTP ${response.status}`);
      const found = discoverOperationIds(await response.text());
      if (!Object.keys(found).length) throw new Error("No known X operation IDs found");
      Object.assign(ids, found);
      return { ...ids };
    },
  };
}

export { ARTICLE_FIELD_TOGGLES };
