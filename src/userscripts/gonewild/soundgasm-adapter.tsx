import { Component, useSyncExternalStore, type ErrorInfo, type ReactNode } from "react";
import { SoundgasmApp, StudioFailure, type SoundgasmData } from "./components/SoundgasmApp.tsx";
import { readNativeMedia, readRecordings } from "./services.ts";
import { safeURL } from "./domain.ts";
import type { MediaResolver } from "./media-resolver.ts";
import styles, { css } from "./Soundgasm.module.css";

// ✨ Constantes extraídas para evitar realocação de strings/arrays a cada ciclo de refresh
const TITLE_SELECTORS = ".jp-audio .jp-title li, .jp-audio .jp-title, .jp-title, h1";
const TITLE_REFRESH_SELECTORS = ".jp-audio .jp-title li, .jp-audio .jp-title, .jp-title";
const DESC_SELECTORS = ".jp-audio .jp-description, .jp-description";
const SOURCE_TTL_MS = 86_400_000;

class SoundgasmBoundary extends Component<
  { children: ReactNode; onFailure: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, _info: ErrorInfo) {
    console.error("[GoneWildStudio] React render failed", error);
    this.props.onFailure();
  }
  render() {
    if (this.state.failed) {
      return <StudioFailure retry={() => this.setState({ failed: false })} />;
    }
    return this.props.children;
  }
}

export async function mountSoundgasm(ctx: any, bridge: any, media?: MediaResolver) {
  const resolveMedia = () => readNativeMedia() || media?.readNative() || "";
  // External bridge data is optional. Never block the Soundgasm UI indefinitely.
  // Bound the wait and continue using native page metadata on failure.
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const context = await Promise.race([
    Promise.resolve()
      .then(() => (typeof bridge?.readLocation === "function" ? bridge.readLocation() : null))
      .catch((error: unknown) => {
        console.warn("[GoneWildStudio] Optional Soundgasm context unavailable", error);
        return null;
      }),
    new Promise<null>((resolve) => {
      timeout = setTimeout(() => resolve(null), 1500);
    }),
  ]).finally(() => clearTimeout(timeout));

  if (ctx.signal.aborted) {
    return;
  }

  const parts = location.pathname.split("/").filter(Boolean);
  if (parts[0] !== "u") {
    return;
  }

  const isProfile = parts.length === 2;

  // ✨ Evita chamar readRecordings() duas vezes na verificação inicial
  let initialRecordings = isProfile ? readRecordings() : [];
  if (isProfile && !initialRecordings.length) {
    await new Promise<void>((resolve) => {
      const finish = () => {
        observer.disconnect();
        clearTimeout(timer);
        ctx.signal.removeEventListener("abort", finish);
        resolve();
      };
      const observer = new MutationObserver(() => {
        initialRecordings = readRecordings();
        if (initialRecordings.length) {
          finish();
        }
      });
      const timer = setTimeout(finish, 6000);
      observer.observe(document.body, { childList: true, subtree: true });
      ctx.signal.addEventListener("abort", finish, { once: true });
    });
    if (ctx.signal.aborted) {
      return;
    }
  }

  const text = (selector: string) => document.querySelector(selector)?.textContent?.trim() || "";

  // ✨ Reutiliza a leitura já feita no perfil (ou lê uma única vez fora do perfil) para não varrer o DOM 2x
  const rawRecordings = isProfile ? initialRecordings : readRecordings();
  if (isProfile && !rawRecordings.length) {
    return; // Keep native empty/unknown profiles usable.
  }

  // Snapshot native metadata before hiding the site's layout; never query our own h1/audio.
  const author = decodeURIComponent(parts[1] || "");
  const storageKey = `gws:source:${author.toLowerCase()}`;

  const title = context?.title || text(TITLE_SELECTORS) || decodeURIComponent(parts.at(-1) || "");
  const description = context?.description || text(DESC_SELECTORS);

  let originalLink: { path: string; href: string; at: number } | null = null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    if (saved && Date.now() - saved.at < SOURCE_TTL_MS) {
      originalLink = saved;
    }
  } catch {}

  const savedOrigin = originalLink?.href ? safeURL(originalLink.href) : null;
  const recordings = rawRecordings.map((recording) => {
    const url = new URL(recording.href);
    if (context?.subreddit) {
      url.searchParams.set("subreddit", context.subreddit);
    }
    return {
      ...recording,
      href:
        originalLink?.path === url.pathname && savedOrigin?.origin === location.origin
          ? savedOrigin.href
          : url.href,
    };
  });

  if (!isProfile) {
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ path: location.pathname, href: location.href, at: Date.now() }),
      );
    } catch {}
  }

  let data: SoundgasmData = {
    title,
    description,
    author,
    subreddit: context?.subreddit || "",
    // ✨ Optional chaining seguro caso bridge não esteja definido ou incompleto
    permalink: typeof bridge?.safeReddit === "function" ? bridge.safeReddit(context?.permalink) : "",
    source: resolveMedia(),
    profile: isProfile,
    recordings,
  };

  ctx.pageStyle(css);
  // Never blank the host page while Safari hydrates jPlayer or Solid.
  // The native Soundgasm player remains available as a guaranteed fallback.
  // ✨ Cache do estado atual da classe para evitar writes redundantes no classList a cada 500ms
  let showingNative = true;
  const native = (show: boolean) => {
    if (showingNative === show) {
return;
}
    showingNative = show;
    document.body.classList.toggle(styles["gws-sg-enhanced"], !show);
  };

  let failed = false;
  const host = document.createElement("div");
  host.id = "gws-sg-root";
  host.dataset.reactMount = "true";
  document.body.append(host);

  // Keep the portal mounted across media refreshes so React retains player state.
  const subscribers = new Set<() => void>();
  const subscribe = (notify: () => void) => {
    subscribers.add(notify);
    return () => {
      subscribers.delete(notify);
    };
  };
  const getSnapshot = () => data;

  function SoundgasmView() {
    const current = useSyncExternalStore(subscribe, getSnapshot);
    return (
      <SoundgasmBoundary
        onFailure={() => {
          failed = true;
          native(true);
        }}
      >
        <SoundgasmApp data={current} bridge={bridge} onNative={native} />
      </SoundgasmBoundary>
    );
  }

  const disposePortal = ctx.ui.mountReact(<SoundgasmView />, host);

  // ✨ Cache do nó renderizado para evitar querySelector repetido após o mount inicial
  let renderedNode: Element | null = null;
  const revealIfReady = () => {
    if (!renderedNode || !renderedNode.isConnected) {
      renderedNode = host.querySelector("#gws-sg-title, #gws-sg-profile-name");
    }
    native(failed || !renderedNode || (!data.profile && !data.source));
  };

  revealIfReady();
  queueMicrotask(revealIfReady);

  // ✨ Flags para pular queries DOM de título/descrição assim que já estiverem resolvidos
  let titleLocked = Boolean(context?.title);
  let descLocked = Boolean(context?.description);

  const refresh = () => {
    if (ctx.signal.aborted) {
      return;
    }

    const patch: Partial<SoundgasmData> = {};

    // ✨ Só consulta readNativeMedia() se ainda não temos a fonte de áudio
    if (!data.source) {
      const source = resolveMedia();
      if (source) {
        patch.source = source;
      }
    }

    if (!titleLocked) {
      const nextTitle = text(TITLE_REFRESH_SELECTORS);
      if (nextTitle) {
        titleLocked = true;
        if (nextTitle !== data.title) {
          patch.title = nextTitle;
        }
      }
    }

    if (!descLocked) {
      const nextDescription = text(DESC_SELECTORS);
      if (nextDescription) {
        descLocked = true;
        if (nextDescription !== data.description) {
          patch.description = nextDescription;
        }
      }
    }

    if (patch.source || patch.title || patch.description) {
      data = { ...data, ...patch };
      if (patch.title) {
        document.title = `${data.title} · GoneWildStudio`;
      }
      for (const notify of subscribers) {
        notify();
      }
    }
  };

  // ✨ Debounce via microtask no MutationObserver para coalescer rajadas de mutações do jPlayer em uma única execução
  let refreshQueued = false;
  const scheduleRefresh = () => {
    if (refreshQueued || ctx.signal.aborted) {
return;
}
    refreshQueued = true;
    queueMicrotask(() => {
      refreshQueued = false;
      refresh();
      revealIfReady();
    });
  };

  ctx.observe(
    document.documentElement,
    (records: MutationRecord[]) => {
      // ✨ Early-exit se título, descrição e áudio já estiverem todos resolvidos e a UI revelada
      if (!showingNative && data.source && titleLocked && descLocked) {
        return;
      }
      for (let i = 0; i < records.length; i++) {
        const target = records[i].target;
        const el = target instanceof Element ? target : target.parentElement;
        if (!el?.closest("[data-react-mount]")) {
          scheduleRefresh();
          break;
        }
      }
    },
    {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src"],
    },
  );

  ctx.interval(() => {
    // ✨ Para de varrer o DOM no intervalo quando todo o estado já convergiu
    if (!showingNative && (isProfile || data.source) && titleLocked && descLocked) {
      return;
    }
    refresh();
    revealIfReady();
  }, 500);

  const titleBefore = document.title;
  document.title = `${data.title} · GoneWildStudio`;

  ctx.onDispose(() => {
    disposePortal();
    subscribers.clear();
    host.remove();
    native(true);
    document.title = titleBefore;
  });
}
