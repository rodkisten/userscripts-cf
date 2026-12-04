// Experimental candidate: the legacy release entry remains unchanged.
import { defineScript } from "@/runtime/broto/capabilities/manifest.js";
import { scope } from "@/runtime/broto/capabilities/scope.js";
import { styles } from "@/runtime/broto/capabilities/styles.js";
import { reactUi } from "@/runtime/broto/capabilities/react-ui.js";
import { dockClient } from "@/runtime/broto/capabilities/dock-client.js";
import { dockHost } from "@/runtime/broto/capabilities/dock-host.js";
import inspector from "./index.js";

export default defineScript({
  id: "inspektor",
  name: "Rod Inspektor · DOM + Network + Console",
  matches: ["http://*/*", "https://*/*"],
  exclude: ["https://rod.migos.club/userscripts/inspector*"],
  runAt: "document-start",
  capabilities: {
    ui: reactUi(), host: dockHost(), dock: dockClient({ id: "inspektor", name: "Inspektor" }),
    styles: styles(), scope: scope(),
  },
  setup(ctx) {
    inspector.init({
      signal: ctx.signal, listen: ctx.scope.listen, onDispose: ctx.scope.onDispose,
      dock: ctx.dock,
      ui: { mountReact: ctx.ui.mountReact, registerStyles: (...css) => ctx.styles.add(css.join("\n")) },
    });
  },
});
