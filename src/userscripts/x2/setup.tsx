import type { BrotoScriptContext } from "@/runtime/broto/sdk.js";
import { createX2State, type X2List } from "@/userscripts/x2/state.js";
import { listFromHref, profileFromPath, LIST_ID } from "@/userscripts/x2/api.js";
import { X2Panel, X2Trigger } from "@/userscripts/x2/ui.js";
import { css } from "@/userscripts/x2/X2.module.css";

const EXCLUDE_SELF = "[data-x2-root]";

export function setupX2({ ctx, ui, watch }: BrotoScriptContext) {
  const state = createX2State();
  ctx.onDispose(state.dispose);

  function rememberVisibleLists() {
    const found = new Map<string, X2List>(state.get().lists.map((item) => [item.id, item]));
    const nodes = document.querySelectorAll<HTMLAnchorElement>("a[href*='/lists/']");
    for (const anchor of nodes) {
      if (anchor.closest(EXCLUDE_SELF)) {
        continue;
      }

      const id = listFromHref(anchor.href, location.origin);
      if (!id) {
        continue;
      }

      const candidate =
        anchor.querySelector("[dir='auto']")?.textContent?.trim() || anchor.textContent?.trim() || "";
      const label = candidate
        .split("\n")[0]
        .replace(/\s*\d[\d.,]*\s*(?:members?|membros?).*$/i, "")
        .trim();
      const previous = found.get(id);
      found.set(id, { id, name: label && label.length < 90 ? label : previous?.name || "Lista " + id });
    }
    const current = listFromHref(location.href, location.origin);
    if (current && !found.has(current)) {
      const title = document
        .querySelector<HTMLElement>("[data-testid='primaryColumn'] h2")
        ?.textContent?.trim();
      found.set(current, { id: current, name: title && title.length < 90 ? title : "Lista " + current });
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
        http={ctx.http}
        signal={ctx.signal}
        portal={portal}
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
      document.querySelector("[data-testid='AppTabBar_Home_Link']")?.closest("nav") ||
      document.querySelector("nav[role='navigation']") ||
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
      const node = document.querySelector("[data-testid='primaryColumn'] [data-testid='UserName']");
      return profileFromPath(location.pathname) && node && !node.closest("article") ? node : null;
    },
  });
  watch(() => {
    rememberVisibleLists();
    const handle = profileFromPath(location.pathname);
    if (handle && !state.get().open && state.get().activeUser !== handle) {
      state.patch({ activeUser: handle });
    }
  });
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

      if (validated.length && !state.get().lists.length) {
        state.patch({ lists: validated.slice(-250) });
      }
    })
    .catch(() => {});
}
