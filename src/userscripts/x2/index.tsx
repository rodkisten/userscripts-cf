import type { ScriptContext } from "@/core/runtime.js";
import { FeatureRuntime } from "@/runtime/broto/feature-runtime.js";
import { observeFeatureDom } from "@/runtime/broto/feature-dom.js";
import { observeNavigation } from "@/runtime/broto/feature-navigation.js";
import { registerShadowStyles } from "@/runtime/react-ui/shadow-styles.js";
import { emitRuntimeDiagnostic } from "@/runtime/diagnostic-events.js";
import { createX2State, type X2List } from "@/userscripts/x2/state.js";
import { listFromHref, profileFromPath, LIST_ID } from "@/userscripts/x2/api.js";
import { X2Panel, X2Trigger } from "@/userscripts/x2/ui.js";
import { css } from "@/userscripts/x2/X2.module.css";
import type { ReactElement } from "react";

const EXCLUDE_SELF = "[data-x2-root]";
const X2_RUNTIME_KEY = "__rodX2RuntimeV1";

type X2RuntimeLease = {
  marker: HTMLElement;
  stop(): void;
};

function start(ctx: ScriptContext): () => void {
  const runtimeOwner = window as typeof window & { __rodX2RuntimeV1?: X2RuntimeLease };
  const existing = runtimeOwner[X2_RUNTIME_KEY];
  if (existing?.marker.isConnected) {
    emitRuntimeDiagnostic(document, {
      kind: "lifecycle",
      script: "x2",
      source: "x2.singleton",
      message: "Existing X2 runtime retained; duplicate start suppressed",
    });
    return () => {};
  }
  existing?.stop();

  for (const stale of document.querySelectorAll<HTMLElement>("[data-x2-root], [data-x2-runtime]")) {
    stale.remove();
  }

  if (!ctx.ui?.mountReact) {
    throw new Error("X2 requires the shared React mount");
  }

  const ui = ctx.ui;
  const state = createX2State();
  const runtime = new FeatureRuntime(window, null, (id, error) => {
    const message = error instanceof Error ? error.message : String(error);
    state.patch({ error: message });
    emitRuntimeDiagnostic(document, { kind: "error", script: "x2", source: id, message });
  });
  const mounts = new Map<string, () => void>();
  const marker = document.createElement("span");
  marker.dataset.x2Runtime = "v1";
  marker.hidden = true;
  document.documentElement.append(marker);

  let stopped = false;
  const stop = () => {
    if (stopped) {
      return;
    }
    stopped = true;
    runtime.dispose();
    for (const cleanup of [...mounts.values()]) {
      cleanup();
    }
    mounts.clear();
    state.dispose();
    marker.remove();
    if (runtimeOwner[X2_RUNTIME_KEY]?.marker === marker) {
      delete runtimeOwner[X2_RUNTIME_KEY];
    }
  };
  runtimeOwner[X2_RUNTIME_KEY] = { marker, stop };
  ctx.onDispose(stop);
  ctx.signal.addEventListener("abort", stop, { once: true });

  function mounted(
    id: string,
    host: HTMLElement,
    component: ReactElement | ((shadow: ShadowRoot) => ReactElement),
  ) {
    host.dataset.x2Root = id;
    const shadow = host.attachShadow({ mode: "open" });
    const releaseStyles = registerShadowStyles(shadow, [css]);
    const target = document.createElement("div");
    shadow.append(target);
    const releaseReact = ui.mountReact(
      typeof component === "function" ? component(shadow) : component,
      target,
    );
    const cleanup = () => {
      releaseReact();
      releaseStyles();
      host.remove();
      mounts.delete(id);
    };
    mounts.set(id, cleanup);
    return cleanup;
  }
  function rememberVisibleLists() {
    const found = new Map<string, X2List>(state.get().lists.map((item) => [item.id, item]));
    const nodes = Array.from(document.links).filter((anchor) => anchor.href.includes("/lists/"));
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

  runtime.register({
    id: "x2.surface",
    scope: "global",
    priority: "critical",
    setup(feature) {
      const host = document.createElement("div");
      host.dataset.x2Position = "floating";
      document.body.append(host);
      const cleanup = mounted("panel", host, (portal) => (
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
      ));
      feature.onDispose(cleanup);
      const triggerHost = document.createElement("span");
      triggerHost.dataset.x2Position = "floating";
      document.body.append(triggerHost);
      feature.onDispose(mounted("trigger", triggerHost, <X2Trigger state={state} />));
      let profileHost: HTMLSpanElement | undefined;
      let releaseProfile: (() => void) | undefined;
      const unmountProfile = () => {
        releaseProfile?.();
        releaseProfile = undefined;
        profileHost = undefined;
      };
      const mountProfile = (username: HTMLElement) => {
        if (profileHost?.isConnected && releaseProfile) {
          if (profileHost.previousElementSibling !== username) {
            username.after(profileHost);
          }
          return;
        }
        unmountProfile();
        const host = document.createElement("span");
        host.dataset.x2Position = "profile";
        username.after(host);
        profileHost = host;
        releaseProfile = mounted("profile", host, <X2Trigger state={state} profile />);
      };
      feature.onDispose(unmountProfile);
      let scheduled = false;
      const scan = () => {
        if (feature.signal.aborted || scheduled) {
          return;
        }

        scheduled = true;
        queueMicrotask(() => {
          scheduled = false;
          if (feature.signal.aborted) {
            return;
          }

          rememberVisibleLists();
          const home = document.querySelector<HTMLElement>("[data-testid='AppTabBar_Home_Link']");
          const nav = home?.closest("nav") || document.querySelector("nav[role='navigation']");
          if (nav && triggerHost.parentElement !== nav) {
            triggerHost.dataset.x2Position = "navigation";
            nav.append(triggerHost);
          } else if (!nav && triggerHost.parentElement !== document.body) {
            triggerHost.dataset.x2Position = "floating";
            document.body.append(triggerHost);
          }
          const handle = profileFromPath(location.pathname);
          const username = handle
            ? document.querySelector<HTMLElement>("[data-testid='primaryColumn'] [data-testid='UserName']")
            : null;
          if (handle && username && !username.closest("article")) {
            mountProfile(username);
            if (!state.get().open) {
              state.patch({ activeUser: handle });
            }
          } else {
            unmountProfile();
          }
        });
      };
      const unobserve = observeFeatureDom(document, scan);
      const unroute = observeNavigation(window, scan);
      feature.onDispose(unobserve);
      feature.onDispose(unroute);
      scan();
    },
  });
  runtime.start();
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
  return stop;
}

export default {
  init(ctx: ScriptContext) {
    if (document.readyState === "loading") {
      const launch = () => {
        if (!ctx.signal.aborted) {
          start(ctx);
        }
      };
      ctx.listen(document, "DOMContentLoaded", launch, { once: true });
      return;
    }
    start(ctx);
  },
};
