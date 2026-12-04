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

function trustedBundles(): string[] {
  const urls = [...document.scripts].map((script) => script.src);
  for (const entry of performance.getEntriesByType("resource")) {
    urls.push(entry.name);
  }
  return [
    ...new Set(
      urls.filter((url) => {
        try {
          const parsed = new URL(url);
          return (
            parsed.origin === "https://abs.twimg.com" &&
            /^\/responsive-web\/[\w./-]+\.js$/.test(parsed.pathname) &&
            !parsed.search &&
            !parsed.hash
          );
        } catch {
          return false;
        }
      }),
    ),
  ]
    .sort((a, b) => Number(/\/main\./.test(b)) - Number(/\/main\./.test(a)))
    .slice(0, 32);
}

export async function getX2Bootstrap(http: X2Http, signal: AbortSignal) {
  signal.throwIfAborted();
  const urls = trustedBundles();
  if (!urls.length) {
    throw new Error("Bundles atuais do X não encontrados.");
  }
  const key = urls.join("\n");
  if (!pending || bundleUrl !== key) {
    bundleUrl = key;
    const flight = (async () => {
      const merged: ReturnType<typeof parseBootstrap> = { bearer: "", ids: {}, features: {} };
      for (const url of urls) {
        try {
          const response = await http.request(url, {
            method: "GET",
            transport: "gm",
            cacheMode: "on",
            timeoutMs: 10_000,
          });
          if (!response.ok) {
            continue;
          }
          const parsed = parseBootstrap(await response.text());
          merged.bearer ||= parsed.bearer;
          Object.assign(merged.ids, parsed.ids);
          if (parsed.ids.ListsManagementPageTimeline) {
            merged.features = parsed.features;
          }
          if (merged.bearer && merged.ids.ListsManagementPageTimeline && merged.ids.ListMemberships) {
            break;
          }
        } catch {
          // A failed public asset must not prevent discovery from other loaded chunks.
        }
      }
      if (!merged.bearer) {
        throw new Error("Credencial pública do cliente X não encontrada.");
      }
      return merged;
    })();
    pending = flight;
    void flight.catch(() => {
      if (pending === flight) {
        pending = undefined;
      }
    });
  }
  const result = await pending;
  signal.throwIfAborted();
  setClientBearer(result.bearer);
  return { ids: result.ids, features: result.features };
}
