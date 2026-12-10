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
  // Emergency compatibility quarantine: do not initialize queries, mounts or observers.
  setup({ ctx, log }) {
    ctx.dock.register([
      {
        id: "compatibility",
        label: "X2 · Modo seguro",
        run: () => log.info("X2 compatibility mode: automatic mounts and network queries disabled"),
      },
    ]);
    log.info("X2 compatibility mode ready");
  },
});