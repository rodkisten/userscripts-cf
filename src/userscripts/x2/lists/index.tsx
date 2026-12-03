import { inspectHttp } from "@/userscripts/x2/shared/api/inspect-http.js";
import type { BrotoScriptContext } from "@/runtime/broto/sdk.js";
import { createX2State, type X2List } from "@/userscripts/x2/lists/store.js";
import { listFromHref, profileFromPath, LIST_ID, readAccountLists } from "@/userscripts/x2/lists/api.js";
import { X2Panel } from "@/userscripts/x2/lists/panel.js";
import { createListJournal } from "@/userscripts/x2/lists/journal.js";
import { css } from "@/userscripts/x2/lists/styles.module.css";

import { selectors } from "@/userscripts/x2/shared/selectors.js";
import { X2Trigger } from "@/userscripts/x2/lists/trigger.js";

export function setupX2({ ctx, ui, watch }: BrotoScriptContext) {
  const state = createX2State();
  const http = inspectHttp(ctx.http);
  let loading = false;
  let loaded = false;
  async function refreshLists() {
    if (loading || ctx.signal.aborted) {
      return;
    }
    loading = true;
    state.patch({ listSource: "loading", listError: "" });
    try {
      const lists = await readAccountLists(http, ctx.signal, ctx.http);
      loaded = true;
      state.patch({ lists, listSource: "api" });
    } catch (error) {
      if (!ctx.signal.aborted) {
        loaded = false;
        state.patch({ listSource: "dom", listError: String(error) });
        rememberVisibleLists();
      }
    } finally {
      loading = false;
    }
  }
  const journal = createListJournal(ctx.storage);
  ctx.onDispose(state.dispose);

  function rememberVisibleLists() {
    if (loaded || loading) {
      return;
    }
    const found = new Map<string, X2List>(state.get().lists.map((item) => [item.id, item]));
    const nodes = document.querySelectorAll<HTMLAnchorElement>(selectors.listLinks);
    for (const anchor of nodes) {
      if (anchor.closest(selectors.root)) {
        continue;
      }

      const id = listFromHref(anchor.href, location.origin);
      if (!id) {
        continue;
      }

      const candidate =
        anchor.querySelector(selectors.autoText)?.textContent?.trim() || anchor.textContent?.trim() || "";
      const label = candidate
        .split("\n")[0]
        .replace(/\s*\d[\d.,]*\s*(?:members?|membros?).*$/i, "")
        .trim();
      const previous = found.get(id);
      if (label && label.length < 90 && !/^\d+$/.test(label)) {
        found.set(id, { id, name: label });
      } else if (previous) {
        found.set(id, previous);
      }
    }
    const current = listFromHref(location.href, location.origin);
    if (current && !found.has(current)) {
      const title = document.querySelector<HTMLElement>(selectors.listTitle)?.textContent?.trim();
      if (title && title.length < 90 && !/^\d+$/.test(title)) {
        found.set(current, { id: current, name: title });
      }
    }
    const next = [...found.values()].slice(-250);
    if (JSON.stringify(next) !== JSON.stringify(state.get().lists)) {
      state.patch({ lists: next });
      void ctx.storage.set("x2.lists.v1", next).catch(() => {});
    }
  }

  ui.mount(
    (portal) => (
      <X2Panel
        state={state}
        http={http}
        journal={journal}
        signal={ctx.signal}
        portal={portal}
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
      if (host.dataset.x2Position !== position) {
        host.dataset.x2Position = position;
      }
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
    if (state.get().listSource === "dom") {
      rememberVisibleLists();
    }
    const handle = profileFromPath(location.pathname);
    if (handle && !state.get().open && state.get().activeUser !== handle) {
      state.patch({ activeUser: handle });
    }
  });
  void refreshLists();
  void ctx.storage
    .get("x2.lists.v1", [])
    .then((saved) => {
      if (ctx.signal.aborted || !Array.isArray(saved)) {
        return;
      }

      const validated = saved.filter((row): row is X2List =>
        Boolean(
          row && typeof row === "object" && LIST_ID.test(String(row.id)) && typeof row.name === "string",
        ),
      );

      if (!loaded && !loading && validated.length && !state.get().lists.length) {
        state.patch({ lists: validated.slice(-250) });
      }
    })
    .catch(() => {});
}
