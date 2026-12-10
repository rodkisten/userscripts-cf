import { inspectHttp } from "@/userscripts/x2/shared/api/inspect-http.js";
import type { BrotoScriptContext } from "@/runtime/broto/sdk.js";
import type { X2RuntimeContext } from "@/userscripts/x2/runtime-context.js";
import type { X2List } from "@/userscripts/x2/lists/store.js";
import { createX2State } from "@/userscripts/x2/lists/store.js";
import { listFromHref, profileFromPath, LIST_ID, readAccountLists } from "@/userscripts/x2/lists/api.js";
import { X2Panel } from "@/userscripts/x2/lists/panel.js";
import { createWriteBudget } from "@/userscripts/x2/shared/mutations/rate-limit.js";
import { createListJournal } from "@/userscripts/x2/lists/journal.js";
import { createListPreferences } from "@/userscripts/x2/lists/preferences.js";
import { css } from "@/userscripts/x2/lists/styles.module.css";
import { selectors } from "@/userscripts/x2/shared/selectors.js";
import { ProfileStrip } from "@/userscripts/x2/lists/profile-strip.js";
import { X2Trigger } from "@/userscripts/x2/lists/trigger.js";
import { createOperationQueries } from "@/userscripts/x2/shared/query/operations.js";
import { createX2Queries } from "@/userscripts/x2/shared/query/client.js";

/** The X2 account lists are remote data, not a second persisted Broto Store. */
export function setupX2({ ctx, ui, watch }: BrotoScriptContext<X2RuntimeContext>, options: { panelOnly?: boolean } = {}) {
  const state = createX2State(ctx);
  const http = inspectHttp(ctx.http);
  const queries = createX2Queries(ctx);
  const operations = createOperationQueries(queries, http, ctx.http);
  const budget = createWriteBudget(ctx.storage, queries.account.id);
  const journal = createListJournal(ctx.storage, queries.account.id);
  const preferences = createListPreferences(ctx.storage, queries.account.id);
  const observer = queries.observe("account-lists", {}, (signal) => readAccountLists(http, signal, ctx.http));
  const fallback = new Map<string, X2List>();
  const cacheKey = queries.account.id ? "x2.lists.cache.v1." + queries.account.id : null;
  let cacheReady = false;
  let nativeListsPath: string | null = null;
  const routeKey = cacheKey ? cacheKey + ".route" : null;
  let saveQueue = Promise.resolve();
  const syncTheme = (host: HTMLElement) => {
    const nativeTheme = document.documentElement.getAttribute("data-theme");
    const theme = nativeTheme === "light" ? "light" : nativeTheme === "dim" ? "dim" : "dark";
    if (host.dataset.x2Theme !== theme) host.dataset.x2Theme = theme;
  };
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
    for (const listener of fallbackListeners) {
      listener();
    }
  };
  const fallbackLists = () => [...fallback.values()].slice(-250);

  function accountListsPath() {
    const current = location.pathname.match(/^\/([a-zA-Z0-9_]{1,15})\/lists\/?$/i);
    if (current && current[1].toLowerCase() !== "i") return location.pathname;
    if (nativeListsPath && !queries.account.changed()) return nativeListsPath;
    const anchor = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].find((node) => /^\/[a-zA-Z0-9_]{1,15}\/lists\/?$/i.test(node.getAttribute("href") ?? "") && !/^\/i\//i.test(node.getAttribute("href") ?? ""));
    return anchor?.getAttribute("href") ?? null;
  }

  function rememberVisibleLists() {
    if (ctx.signal.aborted || queries.account.changed() || !cacheReady) {
      return;
    }
    if (!/^\/[a-zA-Z0-9_]{1,15}\/lists\/?$/i.test(location.pathname) || /^\/i\//i.test(location.pathname)) return;
    let changed = false;
    // The new X renders overlay anchors inside semantic link rows.
    // Restrict discovery to the user's lists, excluding recommendations.
    const heading = [...document.querySelectorAll("h2")].find((node) =>
      /^(Suas Listas|Your Lists)$/i.test(node.textContent?.trim() ?? ""),
    );
    const section = heading?.closest("li");
    // A semantic own-list heading is required on redirected profile routes.
    if (!section) return;
    if (nativeListsPath !== location.pathname) {
      nativeListsPath = location.pathname;
      if (routeKey) void ctx.storage.set(routeKey, nativeListsPath).catch(() => undefined);
    }
    const nodes = section.querySelectorAll<HTMLAnchorElement>(selectors.listLinks);
    for (const anchor of nodes) {
      if (anchor.closest(selectors.root)) {
        continue;
      }
      const id = listFromHref(anchor.href, location.origin);
      if (!id || !LIST_ID.test(id)) {
        continue;
      }
      const row = anchor.closest('[role="link"][data-href]');
      const candidate =
        row?.querySelector(".x-middot-group > div:first-child")?.textContent?.trim() ||
        anchor.querySelector(selectors.autoText)?.textContent?.trim() ||
        anchor.textContent?.trim() || "";
      const label = candidate
        .split("\n")[0]
        .replace(/\s*\d[\d.,]*\s*(?:members?|membros?).*$/i, "")
        .trim();
      if (!label || label.length >= 90 || /^\d+$/.test(label)) {
        continue;
      }
      if (fallback.get(id)?.name !== label) {
        fallback.set(id, { id, name: label });
        changed = true;
      }
    }
    if (changed) {
      notifyFallback();
      if (cacheKey) {
        const snapshot = fallbackLists();
        saveQueue = saveQueue.catch(() => undefined).then(async () => {
          if (!queries.account.changed() && !ctx.signal.aborted) await ctx.storage.set(cacheKey, snapshot);
        });
        void saveQueue.catch(() => undefined);
      }
    }
  }

  function syncFallback() {
    if (ctx.signal.aborted) {
      return;
    }
    const error = observer.getCurrentResult().isError;
    if (fallbackEnabled === error) {
      return;
    }
    fallbackEnabled = error;
    notifyFallback();
    if (fallbackEnabled) {
      rememberVisibleLists();
    }
  }

  void (async () => {
    try {
      const raw: unknown = cacheKey ? await ctx.storage.get(cacheKey, []) : [];
      const route: unknown = routeKey ? await ctx.storage.get(routeKey, null) : null;
      if (typeof route === "string" && /^\/[a-zA-Z0-9_]{1,15}\/lists\/?$/i.test(route) && !/^\/i\//i.test(route)) nativeListsPath = route;
      if (ctx.signal.aborted || queries.account.changed()) return;
      if (Array.isArray(raw)) for (const item of raw.slice(0, 250)) {
        if (item && typeof item.id === "string" && LIST_ID.test(item.id) && typeof item.name === "string" && item.name.length < 90) fallback.set(item.id, { id: item.id, name: item.name });
      }
    } finally {
      cacheReady = true;
      if (!ctx.signal.aborted && !queries.account.changed()) { notifyFallback(); rememberVisibleLists(); }
    }
  })().catch(() => undefined);
  const unsubscribeQuery = observer.subscribe(syncFallback);
  syncFallback();
  ctx.onDispose(() => {
    unsubscribeQuery();
    fallbackListeners.clear();
  });

  const refreshLists = () => observer.refetch({ cancelRefetch: true }).then(() => undefined);

  ui.mount(
    () => (
      <X2Panel
        state={state}
        http={http}
        bootstrapHttp={ctx.http}
        journal={journal}
        budget={budget}
        signal={ctx.signal}
        listsObserver={observer}
        fallbackLists={fallbackLists}
        subscribeFallback={subscribeFallback}
        getFallbackSnapshot={getFallbackSnapshot}
        queries={queries}
        operations={operations}
        preferences={preferences}
        onRefresh={refreshLists}
        onNativeLists={() => {
          const path = accountListsPath();
          if (!path) {
            state.patch({ error: "Abra a página de listas pelo menu nativo do X." });
            return;
          }
          state.patch({ open: false });
          location.assign(path);
        }}
      />
    ),
    {
      styles: [css],
      attributes: { "data-x2-root": "panel", "data-x2-position": "floating" },
      updateHost: syncTheme,
    },
  );

  if (!options.panelOnly) {
  ui.mount(<X2Trigger state={state} />, {
    styles: [css],
    attributes: { "data-x2-root": "trigger" },
    target: () =>
      document.querySelector(selectors.homeLink)?.closest(selectors.nav) ||
      document.querySelector(selectors.navigation) ||
      document.body,
    updateHost: (host, target) => {
      syncTheme(host);
      const position = target === document.body ? "floating" : "navigation";
      if (host.dataset.x2Position !== position) {
        host.dataset.x2Position = position;
      }
    },
  });
  ui.mount(<ProfileStrip state={state} queries={queries} http={http} bootstrapHttp={ctx.http} />, {
    styles: [css],
    attributes: { "data-x2-root": "profile", "data-x2-position": "profile" },
    position: "after",
    updateHost: syncTheme,
    target: () => {
      const node = document.querySelector(selectors.profileName);
      return profileFromPath(location.pathname) && node && !node.closest(selectors.article) ? node : null;
    },
  });
  }
  let switchingAccount = false;
  const checkAccount = () => {
    if (!switchingAccount && queries.account.changed()) {
      switchingAccount = true;
      queries.clear();
      nativeListsPath = null;
      fallback.clear();
      notifyFallback();
      state.patch({ open: false });
      state.patch({ error: "Sessão do X alterada. Atualize a página para reativar o X2." });
    }
  };
  const accountTimer = window.setInterval(checkAccount, 1000);
  ctx.onDispose(() => window.clearInterval(accountTimer));
  if (options.panelOnly) {
    const fallbackTimer = window.setInterval(() => {
      if (state.get().open) rememberVisibleLists();
    }, 2000);
    ctx.onDispose(() => window.clearInterval(fallbackTimer));
  }
  if (!options.panelOnly) watch(() => {
    checkAccount();
    if (fallbackEnabled) {
      rememberVisibleLists();
    }
    const handle = profileFromPath(location.pathname);
    const current = state.get();
    if (handle && !current.open && current.activeUser !== handle) {
      state.patch({ activeUser: handle });
    }
  });
  return { open: () => {
    const handle = profileFromPath(location.pathname);
    state.patch({ open: true, activeUser: handle ?? "" });
    rememberVisibleLists();
  } };
}
