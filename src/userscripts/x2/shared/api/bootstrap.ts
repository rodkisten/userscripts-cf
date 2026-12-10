import type { X2Http } from "@/userscripts/x2/shared/api/types.js";
import { discoverOperationIds } from "@/userscripts/x2/shared/api/discovery.js";
import { operations } from "@/userscripts/x2/shared/api/operations/index.js";
import { setClientBearer } from "@/userscripts/x2/shared/api/session.js";

/** Single-flight read of the trusted X main bundle. No code execution or persistence. */
let pending: Promise<ReturnType<typeof parseBootstrap>> | undefined;
let bundleUrl = "";

export function parseBootstrap(code: string) {
  const bearer = code.match(/AAAA[A-Za-z0-9%_-]{70,250}/)?.[0] ?? "";
  const ids = discoverOperationIds(code);
  const operation = [
    ...code.matchAll(
      /["']?queryId["']?\s*:\s*["']([\w-]{8,64})["']\s*,\s*["']?operationName["']?\s*:\s*["']ListsManagementPageTimeline["']/g,
    ),
  ][0];
  const context = operation ? code.slice(operation.index, (operation.index ?? 0) + 5000) : "";
  const flags = context.match(/["']?featureSwitches["']?\s*:\s*\[([^\]]*)\]/)?.[1] ?? "";
  const features = Object.fromEntries(
    [...flags.matchAll(/["']([^"']+)["']/g)].map((match) => [match[1], false]),
  );
  return { bearer, ids, features };
}

function trustedBundles(): string[] {
  const urls = [...document.scripts].map((script) => script.getAttribute("src") ?? "");
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"], link[rel="preload"][as="script"]')) {
    urls.push(link.getAttribute("href") ?? "");
  }
  for (const entry of performance.getEntriesByType("resource")) {
    urls.push(entry.name);
  }
  return [
    ...new Set(
      urls.filter((url) => url.trim()).flatMap((url) => {
        try {
          const parsed = new URL(url, document.baseURI);
          return (
            parsed.origin === "https://abs.twimg.com" &&
            /^\/[\w./-]+\.(?:m?js)$/.test(parsed.pathname) &&
            !parsed.search &&
            !parsed.hash
          ) ? [parsed.href] : [];
        } catch {
          return [];
        }
      }),
    ),
  ]
    .sort((a, b) => Number(/\/(?:main\.|entry-client-)/.test(b)) - Number(/\/(?:main\.|entry-client-)/.test(a)))
    .slice(0, 96);
}

export async function getX2Bootstrap(http: X2Http, signal: AbortSignal) {
  signal.throwIfAborted();
  const urls = trustedBundles();
  if (!urls.length) {
    throw new Error("Bundles atuais do X não encontrados.");
  }
  const key = [...urls].sort().join("\n");
  if (!pending || bundleUrl !== key) {
    bundleUrl = key;
    const flight = (async () => {
      const merged: ReturnType<typeof parseBootstrap> = { bearer: "", ids: {}, features: {} };
      const required = [...Object.keys(operations), "ListsManagementPageTimeline", "ListMemberships"];
      // Stop only when all supported operations have been discovered.
      const deadline = AbortSignal.timeout(25_000);
      for (let offset = 0; offset < urls.length && !deadline.aborted; offset += 4) {
        const results = await Promise.allSettled(
          urls.slice(offset, offset + 4).map(async (url) => {
            const response = await http.request(url, {
              method: "GET",
              cacheMode: "on",
              timeoutMs: 8_000,
              signal: deadline,
            });
            if (!response.ok) {
              return null;
            }
            return parseBootstrap(await response.text());
          }),
        );
        for (const result of results) {
          if (result.status !== "fulfilled" || !result.value) {
            continue;
          }
          const parsed = result.value;
          merged.bearer ||= parsed.bearer;
          Object.assign(merged.ids, parsed.ids);
          if (parsed.ids.ListsManagementPageTimeline) {
            merged.features = parsed.features;
          }
        }
        if (merged.bearer && required.every((name) => Object.prototype.hasOwnProperty.call(merged.ids, name))) break;
      }
      if (!merged.bearer) {
        throw new Error("Credencial pública do cliente X não encontrada.");
      }
      return merged;
    })();
    pending = flight;
    void flight.then((result) => {
      // Incomplete discovery must not poison the cache for subsequent manual retries.
      if (pending === flight && (!result.ids.ListsManagementPageTimeline || !result.ids.ListMemberships)) {
        pending = undefined;
      }
    }, () => {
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
