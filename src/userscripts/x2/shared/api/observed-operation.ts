/** Export only public operation descriptors, never session headers or payload values. */
export interface ObservedOperation {
  name: string;
  queryId: string;
  method: string;
  endpoint: string;
  variableNames: string[];
  featureNames: string[];
  status?: number;
  durationMs: number;
}

function keys(value: unknown): string[] {
  return value && typeof value === "object" && !Array.isArray(value)
    ? Object.keys(value).filter(key => /^[a-zA-Z_][a-zA-Z0-9_]{0,100}$/.test(key)).slice(0, 200)
    : [];
}

function parse(value: string | null | undefined): Record<string, unknown> {
  if (!value || value.length > 65536) return {};
  try {
    const result = JSON.parse(value);
    return result && typeof result === "object" && !Array.isArray(result) ? result : {};
  } catch { return {}; }
}

export function describeOperation(event: {
  url: string; method: string; requestBody?: string | null; status?: number; durationMs: number;
}, origin: string): ObservedOperation | null {
  try {
    const url = new URL(event.url, origin);
    if (!["https://x.com", "https://twitter.com", "https://api.x.com", "https://api.twitter.com"].includes(url.origin)) return null;
    const match = /^\/(?:i\/api\/)?graphql\/([\w-]{8,64})\/([A-Za-z][A-Za-z0-9_]{0,100})\/?$/.exec(url.pathname);
    if (!match) return null;
    const body = parse(event.requestBody);
    return {
      name: match[2], queryId: match[1], method: event.method,
      endpoint: url.origin + url.pathname,
      variableNames: keys(url.searchParams.has("variables") ? parse(url.searchParams.get("variables")) : body.variables),
      featureNames: keys(url.searchParams.has("features") ? parse(url.searchParams.get("features")) : body.features),
      status: event.status, durationMs: event.durationMs,
    };
  } catch { return null; }
}
