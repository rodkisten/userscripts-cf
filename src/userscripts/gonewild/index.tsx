import { mountMediaSession } from "./media-session.ts";
import { createBridge } from "./bridge.js";
import { installMediaResolver } from "./media-resolver.ts";
import { mountReddit } from "./reddit-adapter.tsx";
import { mountSoundgasm } from "./soundgasm-adapter.tsx";
import { css } from "./Audiochan.module.css";

export default {
  init(ctx: any) {
    ctx.configureStyles?.("gonewild");
    // Instala antes do DOMContentLoaded, quando possível.
    const media = /^(?:www\.)?soundgasm\.net$/i.test(location.hostname) ? installMediaResolver() : undefined;

    if (media) {
ctx.onDispose(media.dispose);
}
    const start = async () => {
      if (ctx.signal.aborted) {
        return;
      }
      const bridge = createBridge();
      if (/^(?:www\.)?soundgasm\.net$/i.test(location.hostname)) {
        mountMediaSession(ctx, media);
        return mountSoundgasm(ctx, bridge, media);
      }
      if (/^(?:www\.)?audiochan\.(?:com|net)$/i.test(location.hostname)) {
        const post = bridge.safeReddit(new URL(location.href).searchParams.get("gws_post"));
        if (!post) {
          return;
        }
        const parent = document.querySelector("main") || document.body;
        const host = document.createElement("div");
        host.id = "gws-audiochan-return";
        parent.insertBefore(host, parent.firstChild);
        const shadow = host.attachShadow({ mode: "open" });
        if (typeof ctx.styleIn === "function") {
          ctx.styleIn(shadow, css, "audiochan");
        } else {
          const sheet = document.createElement("style");
          sheet.setAttribute("data-rod-userscript", "gonewild");
          sheet.textContent = css;
          shadow.append(sheet);
        }
        const container = document.createElement("div");
        shadow.append(container);
        const dispose = ctx.ui.mountReact(
          <a href={post} rel="noopener noreferrer">
            ↶ Voltar ao post no Reddit
          </a>,
          container,
        );
        ctx.onDispose(() => {
          dispose();
          host.remove();
        });
        return;
      }
      mountReddit(ctx, bridge);
    };
    // Never replace native audio DOM before its parser/scripts finish. The
    // Soundgasm adapter also observes media sources initialized after this event.
    const boot = () => void start().catch((error) => console.error("[GoneWildStudio]", error));
    if (document.readyState === "loading") {
      ctx.listen(document, "DOMContentLoaded", boot, { once: true });
    } else {
      boot();
    }
  },
};
