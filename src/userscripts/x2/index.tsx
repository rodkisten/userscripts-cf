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
    grants: ["GM_xmlhttpRequest", "GM.xmlHttpRequest"],
    connect: ["x.com", "twitter.com", "abs.twimg.com"],
  },
  setup(sdk) {
    const { ctx, log, watch } = sdk;
    let pending: Promise<void> | undefined;
    let panel: { open(): void } | undefined;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Listas";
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
      if (nav && button.parentElement !== nav) nav.append(button);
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
