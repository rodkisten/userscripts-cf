import type { X2Http } from "@/userscripts/x2/shared/api/types.js";

/** Local-only event; never forward to persistent or remote diagnostics. */
export const X2_HTTP_EVENT = "rod-http:exchange";
const secret =
  /^(authorization|cookie|set-cookie|x-csrf-token|ct0|auth_token|access_token|refresh_token|password|token|api[_-]?key)$/i;

const MAX_CAPTURE_CHARS = 32_768;

function redact(value: string): string {
  if (value.length > MAX_CAPTURE_CHARS) return "[Payload omitted: capture limit]";
  try {
    return JSON.stringify(JSON.parse(value), (key, item) => (secret.test(key) ? "[REDACTED]" : item));
  } catch {
    return value.replace(
      /((?:^|[&;])(?:ct0|auth_token|access_token|refresh_token|password|token)=)[^&;]*/gi,
      "$1[REDACTED]",
    );
  }
}

function safeUrl(value: string): string {
  const url = new URL(value, location.origin);
  for (const [key, item] of [...url.searchParams]) {
    url.searchParams.set(key, secret.test(key) ? "[REDACTED]" : redact(item));
  }
  return url.href;
}

function headersOf(input?: HeadersInit): Record<string, string> {
  return Object.fromEntries(
    [...new Headers(input)].map(([key, value]) => [key, secret.test(key) ? "[REDACTED]" : value]),
  );
}

export function inspectHttp(http: X2Http): X2Http {
  return {
    async request(input, options) {
      const id = crypto.randomUUID();
      const started = performance.now();
      const request = {
        url: safeUrl(input instanceof Request ? input.url : String(input)),
        method: options?.method ?? (input instanceof Request ? input.method : "GET"),
        headers: headersOf(options?.headers ?? (input instanceof Request ? input.headers : undefined)),
        body: typeof options?.body === "string" ? redact(options.body) : null,
      };
      const emit = (detail: Record<string, unknown>) => {
        try {
          document.dispatchEvent(
            new CustomEvent(X2_HTTP_EVENT, {
              detail: {
                version: 1,
                script: "x2",
                id,
                request,
                durationMs: performance.now() - started,
                ...detail,
              },
            }),
          );
        } catch {
          /* Inspection must not change request outcome. */
        }
      };
      emit({ phase: "request" });
      try {
        const response = await http.request(input, options);
        try {
          const length = Number(response.headers.get("content-length"));
          if (!Number.isFinite(length) || length <= 0 || length > MAX_CAPTURE_CHARS || response.headers.get("content-encoding")) {
            emit({ phase: "response", response: { status: response.status, headers: headersOf(response.headers), body: null, bodyUnavailable: true } });
            return response;
          }
          const clone = response.clone();
          void clone.text().then(
            (body) =>
              emit({
                phase: "response",
                response: {
                  status: response.status,
                  headers: headersOf(response.headers),
                  body: redact(body),
                },
              }),
            () =>
              emit({
                phase: "response",
                response: { status: response.status, body: null, bodyUnavailable: true },
              }),
          );
        } catch {
          emit({
            phase: "response",
            response: { status: response.status, body: null, bodyUnavailable: true },
          });
        }
        return response;
      } catch (error) {
        emit({ phase: "error", error: error instanceof Error ? error.name : "RequestError" });
        throw error;
      }
    },
  };
}
