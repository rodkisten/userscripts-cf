import { defineCapability } from "./core.js";
import { reactUi } from "./react-ui.js";
import { installRodDock } from "@/runtime/react-ui/rod-dock.js";

export function dockHost() {
  return defineCapability({
    id: "dock-host",
    dependencies: [reactUi()],
    create(context) {
      // Respect a previously installed Dock in any world. Never replace its modules.
      if (document.querySelector("[data-rod-dock]")) return { api: Object.freeze({ owned: false as boolean }) };
      const instance = installRodDock({ mountSharedReact: context["react-ui"].mountSharedReact });
      return { api: Object.freeze({ owned: true as boolean }), dispose: () => instance.dispose() };
    },
  });
}
