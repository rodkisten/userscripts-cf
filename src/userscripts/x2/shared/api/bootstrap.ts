import type { X2Http } from "@/userscripts/x2/shared/api/types.js";
import { discoverOperationIds } from "@/userscripts/x2/shared/api/discovery.js";
import { setClientBearer } from "@/userscripts/x2/shared/api/session.js";

/** Single-flight read of the trusted X main bundle. No code execution or persistence. */
let pending: Promise<ReturnType<typeof parseBootstrap>> | undefined;
let bundleUrl = "";

export function parseBootstrap(code: string) {
  const bearer = code.match(/AAAA[A-Za-z0-9%_-]{70,250}/)?.[0] ?? "";
  const ids = discoverOperationIds(code);
  const operation = [
    ...code.matchAll(
      /queryId\s*:\s*["']([\w-]{8,64})["']\s*,\s*operationName\s*:\s*["']ListsManagementPageTimeline["']/g,
    ),
  ][0];
  const context = operation ? code.slice(operation.index, (operation.index ?? 0) + 5000) : "";
  const flags = context.match(/featureSwitches:\s*\[([^\]]*)\]/)?.[1] ?? "";
  const features = Object.fromEntries(
    [...flags.matchAll(/["']([^"']+)["']/g)].map((match) => [match[1], false]),
  );
  return { bearer, ids, features };
}

function trustedBundle(): string | null {
  return (
    [...document.scripts]
      .map((script) => script.src)
      .find((url) => /^https:\/\/abs\.twimg\.com\/responsive-web\/.*\/main\.[^/]+\.js$/.test(url)) ?? null
  );
}

export async function getX2Bootstrap(http: X2Http, signal: AbortSignal) {
  signal.throwIfAborted();
  const url = trustedBundle();
  if (!url) {
    throw new Error("Bundle atual do X não encontrado.");
  }
  if (!pending || bundleUrl !== url) {
    bundleUrl = url;
    pending = http
      .request(url, { signal, transport: "gm", cacheMode: "on", timeoutMs: 30_000 })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Bundle do X: HTTP " + response.status);
        }
        const parsed = parseBootstrap(await response.text());
        if (!parsed.bearer) {
          throw new Error("Credencial pública do cliente X não encontrada.");
        }
        return parsed;
      })
      .catch((error: unknown) => {
        pending = undefined;
        throw error;
      });
  }
  const result = await pending;
  signal.throwIfAborted();
  setClientBearer(result.bearer);
  return { ids: result.ids, features: result.features };
}
