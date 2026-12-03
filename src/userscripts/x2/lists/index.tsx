import { inspectHttp } from "@/userscripts/x2/shared/api/inspect-http.js";
import type { BrotoScriptContext } from "@/runtime/broto/sdk.js";
import type { X2List } from "@/userscripts/x2/lists/store.js";
import { createX2State } from "@/userscripts/x2/lists/store.js";
import { listFromHref, profileFromPath, LIST_ID, readAccountLists } from "@/userscripts/x2/lists/api.js";
import { X2Panel } from "@/userscripts/x2/lists/panel.js";
import { createListJournal } from "@/userscripts/x2/lists/journal.js";
import { css } from "@/userscripts/x2/lists/styles.module.css";
import { selectors } from "@/userscripts/x2/shared/selectors.js";
import { X2Trigger } from "@/userscripts/x2/lists/trigger.js";
import { QueryObserver, type QueryClient } from "@tanstack/query-core";

/** The X2 account lists are remote data, not a second persisted Broto Store. */
export function setupX2({ ctx, ui, watch }: BrotoScriptContext) {
  const state = createX2State(ctx);
  const http = inspectHttp(ctx.http);
  const queryClient = (ctx.query as { readonly client?: QueryClient } | undefined)?.client;
  if (!queryClient) {
    throw new Error("X2 requires the Broto TanStack Query capability");
  }

  const listsKey = ["x2", ctx.id, location.origin, "account-lists"] as const;
  const journal = createListJournal(ctx.storage);
  const observer = new QueryObserver<X2List[]>(queryClient, {
    queryKey: listsKey,
    queryFn: ({ signal }) => readAccountLists(http, signal, ctx.http),
    retry: false,
    staleTime: 60_000,
  });
  const fallback = new Map<string, X2List>();
  let fallbackEnabled = false;
  let fallbackRevision = 0;
  const fallbackListeners = new Set<() => void>();
  const getFallbackSnapshot = () => fallbackRevision;
  const subscribeFallback = (listener: () => void) => {
    fallbackListeners.add(listener);
    return () => fallbackListeners.delete(listener);
  };
  const notifyFallback = () => {
    fallbackRevision++;
    for (const listener of fallbackListeners) listener();
  };
  const fallbackLists = () => [...fallback.values()].slice(-250);

  function rememberVisibleLists() {
    if (!fallbackEnabled || ctx.signal.aborted) return;
    let changed = false;
    const nodes = document.querySelectorAll<HTMLAnchorElement>(selectors.listLinks);
    for (const anchor of nodes) {
      if (anchor.closest(selectors.root)) continue;
      const id = listFromHref(anchor.href, location.origin);
      if (!id || !LIST_ID.test(id)) continue;
      const candidate =
        anchor.querySelector(selectors.autoText)?.textContent?.trim() || anchor.textContent?.trim() || "";
      const label = candidate
        .split("\n")[0]
        .replace(/\s*\d[\d.,]*\s*(?:members?|membros?).*$/i, "")
        .trim();
      if (!label || label.length >= 90 || /^\d+$/.test(label)) continue;
      if (fallback.get(id)?.name !== label) {
        fallback.set(id, { id, name: label });
        changed = true;
      }
    }
    const current = listFromHref(location.href, location.origin);
    if (current && !fallback.has(current)) {
      const title = document.querySelector<HTMLElement>(selectors.listTitle)?.textContent?.trim();
      if (title && title.length < 90 && !/^\d+$/.test(title)) {
        fallback.set(current, { id: current, name: title });
        changed = true;
      }
    }
    if (changed) notifyFallback();
  }

  function syncFallback() {
    if (ctx.signal.aborted) return;
    const error = observer.getCurrentResult().isError;
    if (fallbackEnabled === error) return;
    fallbackEnabled = error;
    fallback.clear();
    notifyFallback();
    if (fallbackEnabled) rememberVisibleLists();
  }

  const unsubscribeQuery = observer.subscribe(syncFallback);
  syncFallback();
  ctx.onDispose(() => {
    unsubscribeQuery();
    fallbackListeners.clear();
    void queryClient.cancelQueries({ queryKey: listsKey, exact: true });
    queryClient.removeQueries({ queryKey: listsKey, exact: true });
  });

  function refreshLists() {
    // The observer owns loading, error and cached data for this operation.
    return observer.refetch({ cancelRefetch: true }).then(() => undefined);
  }

  ui.mount(
    (portal) => (
      <X2Panel
        state={state}
        http={http}
        journal={journal}
        signal={ctx.signal}
        portal={portal}
        listsObserver={observer}
        fallbackLists={fallbackLists}
        subscribeFallback={subscribeFallback}
        getFallbackSnapshot={getFallbackSnapshot}
        onRefresh={refreshLists}
        onNativeLists={() => {
          state.patch({ open: false });
          location.assign("/i/lists");
        }}
      />
    ),
    { styles: [css], attributes: { "data-x2-root": "panel", "data-x2-position": "floating" } },
  );

  ui.mount(<X2Trigger state={state} />, {
    styles: [css],
    attributes: { "data-x2-root": "trigger" },
    target: () =>
      document.querySelector(selectors.homeLink)?.closest(selectors.nav) ||
      document.querySelector(selectors.navigation) ||
      document.body,
    updateHost: (host, target) => {
      const position = target === document.body ? "floating" : "navigation";
      if (host.dataset.x2Position !== position) host.dataset.x2Position = position;
    },
  });
  ui.mount(<X2Trigger state={state} profile />, {
    styles: [css],
    attributes: { "data-x2-root": "profile", "data-x2-position": "profile" },
    position: "after",
    target: () => {
      const node = document.querySelector(selectors.profileName);
      return profileFromPath(location.pathname) && node && !node.closest(selectors.article) ? node : null;
    },
  });
  watch(() => {
    if (fallbackEnabled) rememberVisibleLists();
    const handle = profileFromPath(location.pathname);
    const current = state.get();
    if (handle && !current.open && current.activeUser !== handle) {
      state.patch({ activeUser: handle });
    }
  });
}
