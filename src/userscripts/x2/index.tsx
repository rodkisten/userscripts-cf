import { defineScript } from "@/runtime/broto/sdk.js";

export default defineScript({
  id: "x2",
  metadata: {
    name: "X2 · Listas",
    namespace: "https://migos.club/x2",
    world: "sandbox",
    unified: false,
    tags: ["x", "lists", "experimental"],
    matches: ["https://x.com/*", "https://twitter.com/*"],
    exclude: [],
    grants: ["unsafeWindow", "GM_xmlhttpRequest", "GM.xmlHttpRequest"],
    connect: ["x.com", "twitter.com", "abs.twimg.com"],
  },
  setup(sdk) {
    const { ctx, log, watch } = sdk;
    void import("./shared/api/native-observer.js").then(({ startNativeOperationObserver }) => {
      if (ctx.signal.aborted) return;
      const observer = startNativeOperationObserver(ctx.signal);
      if (!observer.available) log.error("X2: native network observation unavailable");
    }).catch(error => log.error(String(error)));
    let pending: Promise<void> | undefined;
    let panel: { open(): void } | undefined;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "outline-focus flex size-full items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2";
    button.innerHTML = '<span class="relative"><span class="flex size-6 items-center justify-center *:size-full"><svg aria-hidden="true" display="flex" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" height="1em" width="1em" viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg></span></span>';
    button.setAttribute("aria-label", "Abrir listas X2");
    button.addEventListener("click", () => {
      if (ctx.signal.aborted) return;
      if (panel) { panel.open(); return; }
      if (pending) return;
      pending = import("./lists/index.js").then(({ setupX2 }) => {
        if (ctx.signal.aborted) return;
        panel = setupX2(sdk, { panelOnly: true });
        panel.open();
      }).catch(error => log.error(String(error))).finally(() => { pending = undefined; });
    });
    const hidden = new Set<HTMLElement>();
    watch(() => {
      const nav = document.querySelector('nav[aria-label="Principal"],nav[aria-label="Primary"],nav[data-bottom-bar]');
      const grok = nav?.querySelector<HTMLAnchorElement>('a[href="/i/grok"]');
      if (grok?.parentElement && button.parentElement !== grok.parentElement) {
        grok.before(button);
      } else if (nav && !nav.contains(button)) {
        nav.append(button);
      }
      for (const node of document.querySelectorAll<HTMLElement>('a[href="/i/grok"],a[href^="/i/grok/"],button[aria-label*="Grok" i]')) {
        if (!node.hidden) { node.hidden = true; hidden.add(node); }
      }
    });
    ctx.onDispose(() => {
      button.remove();
      for (const node of hidden) node.hidden = false;
      hidden.clear();
    });
  },
});
