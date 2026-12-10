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
    const { ctx, log } = sdk;
    let pending: Promise<void> | undefined;
    let panel: { open(): void } | undefined;
    ctx.dock.register([
      {
        id: "lists",
        label: "X2 · Abrir listas",
        run: () => {
          if (ctx.signal.aborted) return;
          if (panel) { panel.open(); return; }
          if (pending) return;
          pending = import("./lists/index.js").then(({ setupX2 }) => {
            if (ctx.signal.aborted) return;
            panel = setupX2(sdk, { panelOnly: true });
            panel.open();
          }).catch(error => {
            log.error(String(error));
          }).finally(() => { pending = undefined; });
        },
      },
    ]);
    log.info("X2 manual panel mode ready");
  },
});